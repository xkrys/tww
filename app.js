const STORAGE_KEY = "tww_bt_calc_v1";

const state = {
  roster: null,
  hive: null,
  schedule: null,
  records: null,
  sortKey: "powerRank",
  sortAsc: true,
  hiveMode: "assigned",
  btRecordTab: "bt1",
  calc: {
    marches: 6,
    rallyCap: 120000,
    joinCap: 80000,
    ratioInf: 10,
    ratioCav: 10,
    ratioArc: 80,
    poolInf: 97528,
    poolCav: 78579,
    poolArc: 128568,
  },
};

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
const fmtCompact = (n) => {
  const num = Number(n) || 0;
  if (num >= 1e9) return (num / 1e9).toFixed(2) + "B";
  if (num >= 1e6) return (num / 1e6).toFixed(1) + "M";
  if (num >= 1e3) return (num / 1e3).toFixed(1) + "K";
  return String(num);
};

async function init() {
  loadCalcFromStorage();
  bindNavigation();
  bindCalculator();
  bindScreenshotOCR();

  const [roster, hive, schedule, records] = await Promise.all([
    fetch("data/roster.json").then((r) => r.json()),
    fetch("data/hive.json").then((r) => r.json()),
    fetch("data/bt_schedule.json").then((r) => r.json()),
    fetch("data/bt_records.json").then((r) => r.json()),
  ]);

  state.roster = roster;
  state.hive = hive;
  state.schedule = schedule;
  state.records = records;

  document.getElementById("meta-members").textContent = roster.meta.activeCount;
  document.getElementById("meta-updated").textContent = roster.meta.lastUpdate;

  renderRoster();
  renderHive();
  renderSchedule();
  renderRecords();
}

function bindNavigation() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });
}

/* ---------------- CALCULATOR ---------------- */
function loadCalcFromStorage() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved) Object.assign(state.calc, saved);
  } catch (_) {}
}

function saveCalcToStorage() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.calc));
  } catch (_) {}
}

function bindCalculator() {
  const fields = {
    "calc-marches": "marches",
    "calc-rally-cap": "rallyCap",
    "calc-join-cap": "joinCap",
    "ratio-inf": "ratioInf",
    "ratio-cav": "ratioCav",
    "ratio-arc": "ratioArc",
    "pool-inf": "poolInf",
    "pool-cav": "poolCav",
    "pool-arc": "poolArc",
  };

  Object.entries(fields).forEach(([id, key]) => {
    const el = document.getElementById(id);
    el.value = state.calc[key];
    el.addEventListener("input", () => {
      state.calc[key] = Math.max(0, Number(el.value) || 0);
      saveCalcToStorage();
      recalc();
    });
  });

  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [i, c, a] = btn.dataset.preset.split(",").map(Number);
      state.calc.ratioInf = i;
      state.calc.ratioCav = c;
      state.calc.ratioArc = a;
      document.getElementById("ratio-inf").value = i;
      document.getElementById("ratio-cav").value = c;
      document.getElementById("ratio-arc").value = a;
      saveCalcToStorage();
      recalc();
    });
  });

  document.getElementById("btn-reset-calc").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });

  document.getElementById("btn-copy-loadout").addEventListener("click", () => {
    const text = buildClipboardSummary();
    navigator.clipboard?.writeText(text);
    const btn = document.getElementById("btn-copy-loadout");
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = "Copy Loadout"), 1500);
  });

  recalc();
}

function computeBearTrap() {
  const c = state.calc;
  const totalMarches = Math.max(1, Math.floor(c.marches));
  const joiners = Math.max(0, totalMarches - 1);
  const rSum = c.ratioInf + c.ratioCav + c.ratioArc;
  const norm = rSum > 0 ? rSum : 100;

  const wInf = c.ratioInf / norm;
  const wCav = c.ratioCav / norm;
  const wArc = c.ratioArc / norm;

  const totalCap = c.rallyCap + joiners * c.joinCap;
  const idealNeed = {
    inf: Math.round(totalCap * wInf),
    cav: Math.round(totalCap * wCav),
    arc: Math.round(totalCap * wArc),
  };

  // Scale down proportionally if a troop type pool is smaller than ideal demand across all marches
  const scale = {
    inf: idealNeed.inf > 0 ? Math.min(1, c.poolInf / idealNeed.inf) : 1,
    cav: idealNeed.cav > 0 ? Math.min(1, c.poolCav / idealNeed.cav) : 1,
    arc: idealNeed.arc > 0 ? Math.min(1, c.poolArc / idealNeed.arc) : 1,
  };

  const rally = {
    inf: Math.floor(c.rallyCap * wInf * scale.inf),
    cav: Math.floor(c.rallyCap * wCav * scale.cav),
    arc: Math.floor(c.rallyCap * wArc * scale.arc),
  };
  rally.total = rally.inf + rally.cav + rally.arc;

  const joiner = {
    inf: Math.floor(c.joinCap * wInf * scale.inf),
    cav: Math.floor(c.joinCap * wCav * scale.cav),
    arc: Math.floor(c.joinCap * wArc * scale.arc),
  };
  joiner.total = joiner.inf + joiner.cav + joiner.arc;

  const deployed = {
    inf: rally.inf + joiners * joiner.inf,
    cav: rally.cav + joiners * joiner.cav,
    arc: rally.arc + joiners * joiner.arc,
  };

  return { totalMarches, joiners, rSum, idealNeed, rally, joiner, deployed };
}

function recalc() {
  const c = state.calc;
  const res = computeBearTrap();

  const warn = document.getElementById("ratio-warning");
  document.getElementById("ratio-sum").textContent = res.rSum;
  warn.classList.toggle("hidden", res.rSum === 100);

  const rallyFill = c.rallyCap > 0 ? Math.round((res.rally.total / c.rallyCap) * 100) : 0;
  const joinFill = c.joinCap > 0 ? Math.round((res.joiner.total / c.joinCap) * 100) : 0;

  const marchRows = [
    `<tr>
      <td><strong>Own Rally (×1)</strong></td>
      <td class="num">${fmt(res.rally.inf)}</td>
      <td class="num">${fmt(res.rally.cav)}</td>
      <td class="num">${fmt(res.rally.arc)}</td>
      <td class="num"><strong>${fmt(res.rally.total)}</strong></td>
      <td class="num">${rallyFill}%</td>
    </tr>`,
  ];

  if (res.joiners > 0) {
    marchRows.push(`<tr>
      <td><strong>Joiner March (×${res.joiners})</strong></td>
      <td class="num">${fmt(res.joiner.inf)}</td>
      <td class="num">${fmt(res.joiner.cav)}</td>
      <td class="num">${fmt(res.joiner.arc)}</td>
      <td class="num"><strong>${fmt(res.joiner.total)}</strong></td>
      <td class="num">${joinFill}%</td>
    </tr>`);
  }
  document.getElementById("calc-march-rows").innerHTML = marchRows.join("");

  const types = [
    { label: "🛡️ Infantry", pool: c.poolInf, need: res.idealNeed.inf, dep: res.deployed.inf },
    { label: "🐎 Cavalry", pool: c.poolCav, need: res.idealNeed.cav, dep: res.deployed.cav },
    { label: "🏹 Archers", pool: c.poolArc, need: res.idealNeed.arc, dep: res.deployed.arc },
  ];

  document.getElementById("calc-pool-rows").innerHTML = types
    .map(
      (t) => `<tr>
      <td>${t.label}</td>
      <td class="num">${fmt(t.pool)}</td>
      <td class="num">${fmt(t.need)}</td>
      <td class="num"><strong>${fmt(t.dep)}</strong></td>
      <td class="num">${fmt(Math.max(0, t.pool - t.dep))}</td>
    </tr>`
    )
    .join("");

  const shortages = types.filter((t) => t.pool < t.need).map((t) => t.label);
  document.getElementById("calc-bottleneck").textContent = shortages.length
    ? `Bottleneck: ${shortages.join(", ")} below ideal target across ${res.totalMarches} marches — marches scaled evenly to avoid running dry.`
    : `All ${res.totalMarches} marches can deploy at 100% of your target ratio.`;
}

function buildClipboardSummary() {
  const r = computeBearTrap();
  return [
    `[TWW] Bear Trap Loadout (${state.calc.ratioInf}/${state.calc.ratioCav}/${state.calc.ratioArc})`,
    `Own Rally: ${fmt(r.rally.inf)} Inf / ${fmt(r.rally.cav)} Cav / ${fmt(r.rally.arc)} Arc`,
    r.joiners > 0
      ? `Joiners (x${r.joiners}): ${fmt(r.joiner.inf)} Inf / ${fmt(r.joiner.cav)} Cav / ${fmt(r.joiner.arc)} Arc`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/* ---------------- ROSTER ---------------- */
function renderRoster() {
  const { meta, members } = state.roster;
  const assignedCounts = {};
  members.forEach((m) => {
    if (!m.departed && m.assignedLocation) {
      assignedCounts[m.assignedLocation] = (assignedCounts[m.assignedLocation] || 0) + 1;
    }
  });

  document.getElementById("roster-kpis").innerHTML = [
    { label: "Active Members", val: meta.activeCount },
    { label: "Median TG Level", val: `TG ${meta.medians.tgLevel}` },
    { label: "Median Power", val: fmtCompact(meta.medians.power) },
    { label: "Median Kills", val: fmtCompact(meta.medians.kills) },
    { label: "Median BT Record", val: fmtCompact(meta.medians.btPersonalRecord) },
  ]
    .map((k) => `<div class="kpi-card"><div class="label">${k.label}</div><div class="val">${k.val}</div></div>`)
    .join("");

  const updateTable = () => {
    const q = document.getElementById("roster-search").value.trim().toLowerCase();
    const role = document.getElementById("roster-role-filter").value;
    const status = document.getElementById("roster-status-filter").value;

    const filtered = members
      .filter((m) => {
        if (status === "ACTIVE" && m.departed) return false;
        if (status === "MISPLACED") {
          if (m.departed) return false;
          const collided = m.currentLocation && assignedCounts[m.currentLocation] > 1;
          const wrongSpot = m.assignedLocation && m.currentLocation !== m.assignedLocation;
          if (!collided && !wrongSpot) return false;
        }
        if (role !== "ALL" && m.role !== role) return false;
        if (q) {
          const hay = [m.governorName, m.id, ...(m.previousNames || [])].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const va = a[state.sortKey] ?? 999999999;
        const vb = b[state.sortKey] ?? 999999999;
        if (typeof va === "string") return state.sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
        return state.sortAsc ? va - vb : vb - va;
      });

    document.getElementById("roster-tbody").innerHTML = filtered
      .map((m) => {
        const collided = !m.departed && m.currentLocation && assignedCounts[m.currentLocation] > 1;
        const misplaced = !m.departed && m.assignedLocation && m.currentLocation !== m.assignedLocation;
        const rowClass = m.departed ? "row-departed" : collided ? "row-collision" : misplaced ? "row-misplaced" : "";
        const alias = m.previousNames?.length ? `<div class="muted" style="font-size:0.75rem">aka ${m.previousNames.join(", ")}</div>` : "";
        return `<tr class="${rowClass}">
          <td>${m.powerRank ?? "—"}</td>
          <td><strong>${m.governorName}</strong>${alias}</td>
          <td><span class="badge badge-${m.role}">${m.role}</span></td>
          <td class="num">${m.tgLevel}</td>
          <td class="num">${fmtCompact(m.power)}</td>
          <td class="num">${fmtCompact(m.kills)}</td>
          <td class="num">${fmtCompact(m.btPersonalRecord)}</td>
          <td>${m.troops.infantry} / ${m.troops.cavalry} / ${m.troops.archer}</td>
          <td>${m.currentLocation || "—"} <span class="muted">→ ${m.assignedLocation || "Unassigned"}</span></td>
        </tr>`;
      })
      .join("");
  };

  ["roster-search", "roster-role-filter", "roster-status-filter"].forEach((id) =>
    document.getElementById(id).addEventListener("input", updateTable)
  );

  document.querySelectorAll("#roster-table th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      state.sortAsc = state.sortKey === key ? !state.sortAsc : true;
      state.sortKey = key;
      updateTable();
    });
  });

  updateTable();
}

/* ---------------- HIVE MAP ---------------- */
function renderHive() {
  const { meta, landmarks, slots } = state.hive;
  const membersById = Object.fromEntries(state.roster.members.map((m) => [m.id, m]));

  document.querySelectorAll("[data-hive-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-hive-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.hiveMode = btn.dataset.hiveMode;
      drawGrid();
    });
  });

  function drawGrid() {
    const landmarkMap = {};
    landmarks.forEach((l) => {
      landmarkMap[`${l.x},${l.y}`] = l;
    });

    const occupantMap = {};
    if (state.hiveMode === "assigned") {
      slots.forEach((s) => {
        const m = membersById[s.assignedMemberId];
        if (!m) return;
        const ok = m.currentLocation === `X:${s.x} Y:${s.y}`;
        occupantMap[`${s.x},${s.y}`] = { name: m.governorName, cls: ok ? "ok" : "warn" };
      });
    } else {
      state.roster.members
        .filter((m) => !m.departed && m.currentLocation)
        .forEach((m) => {
          const match = m.currentLocation.match(/X:(\d+)\s*Y:(\d+)/);
          if (!match) return;
          const key = `${match[1]},${match[2]}`;
          const rightSpot = m.currentLocation === m.assignedLocation;
          occupantMap[key] = occupantMap[key]
            ? { name: `${occupantMap[key].name} + ${m.governorName}`, cls: "bad" }
            : { name: m.governorName, cls: rightSpot ? "ok" : "warn" };
        });
    }

    const cells = [];
    for (let r = 0; r < meta.gridRows; r++) {
      for (let c = 0; c < meta.gridCols; c++) {
        const x = meta.xOffset + c;
        const y = meta.yOffset - r;
        const key = `${x},${y}`;
        const lm = landmarkMap[key];
        const occ = occupantMap[key];

        if (lm) {
          cells.push(`<div class="cell landmark" title="${lm.label} (X:${x} Y:${y})">
            <span class="name">${lm.type === "flag" ? "🚩" : lm.label}</span>
            <span class="coord">${x},${y}</span>
          </div>`);
        } else if (occ) {
          cells.push(`<div class="cell ${occ.cls}" title="${occ.name} (X:${x} Y:${y})">
            <span class="name">${occ.name.slice(0, 10)}</span>
            <span class="coord">${x},${y}</span>
          </div>`);
        } else {
          cells.push(`<div class="cell"><span class="coord">${x},${y}</span></div>`);
        }
      }
    }
    document.getElementById("hive-grid").innerHTML = cells.join("");
  }

  drawGrid();
}

/* ---------------- BT SCHEDULE ---------------- */
function renderSchedule() {
  const { meta, slots } = state.schedule;
  document.getElementById("schedule-peaks").textContent = `Peak Slots: BT1 ${meta.recommendedBT1} · BT2 ${meta.recommendedBT2}`;

  const maxScore = Math.max(...slots.map((s) => s.score), 0.01);
  const renderBars = (trap, elId) => {
    const list = slots.filter((s) => s.trap === trap);
    document.getElementById(elId).innerHTML = list
      .map((s) => {
        const pct = Math.round((s.score / maxScore) * 100);
        const isTop = s.rank === 1;
        return `<div class="bar-row">
          <strong>${s.utc}</strong>
          <div class="bar-track"><div class="bar-fill ${isTop ? "top" : ""}" style="width:${pct}%"></div></div>
          <span class="num">${(s.score * 100).toFixed(1)}% ${isTop ? "★" : ""}</span>
        </div>`;
      })
      .join("");
  };

  renderBars("BT1", "bt1-bars");
  renderBars("BT2", "bt2-bars");
}

/* ---------------- BT RECORDS ---------------- */
function renderRecords() {
  document.querySelectorAll("[data-bt-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-bt-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.btRecordTab = btn.dataset.btTab;
      drawRecords();
    });
  });

  function drawRecords() {
    const events = state.records[state.btRecordTab] || [];
    const medals = ["🥇", "🥈", "🥉"];
    document.getElementById("records-list").innerHTML = events
      .map(
        (ev) => `<div class="card">
        <div class="card-head">
          <h3>${ev.date}</h3>
          <span class="badge">👥 ${ev.participants}</span>
        </div>
        <ul class="podium-list">
          ${ev.podium.map((name, i) => `<li>${medals[i] || "•"} <strong>${name}</strong></li>`).join("")}
        </ul>
        <div class="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Governor</th><th class="num">Damage</th></tr></thead>
            <tbody>
              ${ev.scores
                .slice(0, 10)
                .map((s, idx) => `<tr><td>${idx + 1}</td><td>${s.name}</td><td class="num">${fmt(s.damage)}</td></tr>`)
                .join("")}
            </tbody>
          </table>
        </div>
      </div>`
      )
      .join("");
  }

  drawRecords();
}

init();

/* ---------------- CLIENT-SIDE OCR (TESSERACT.JS) ---------------- */
const TIER_WEIGHTS = {
  apex: 10,
  supreme: 9,
  royal: 8,
  elite: 7,
  veteran: 6,
  guard: 5,
  skilled: 4,
  trained: 3,
  militia: 2,
  recruit: 1,
};

function bindScreenshotOCR() {
  const dropzone = document.getElementById("ocr-dropzone");
  const fileInput = document.getElementById("ocr-file");
  const tierToggle = document.getElementById("ocr-top-tier-only");
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    if (e.target.files?.[0]) processTroopScreenshot(e.target.files[0]);
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer.files?.[0]) processTroopScreenshot(e.dataTransfer.files[0]);
  });

  document.addEventListener("paste", (e) => {
    const calcPanel = document.getElementById("tab-calculator");
    if (!calcPanel?.classList.contains("active")) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) processTroopScreenshot(item.getAsFile());
  });

  tierToggle.addEventListener("change", () => {
    if (state.lastOcrEntries) applyParsedTroops(state.lastOcrEntries, state.lastOcrMarches);
  });
}

function preprocessScreenshot(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // Crop out top status bar (top 11%) and bottom Formations button (bottom 14%)
      // Upscale 2x and increase contrast so dark text on cream card reads cleanly
      const cropY = Math.round(img.height * 0.11);
      const cropH = Math.round(img.height * 0.75);
      const scale = img.width < 800 ? 2.5 : 1.5;

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(cropH * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, cropY, img.width, cropH, 0, 0, canvas.width, canvas.height);

      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = frame.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        // Boost contrast around dark text on warm beige background
        const boosted = lum < 135 ? Math.max(0, lum * 0.55) : Math.min(255, 190 + (lum - 135) * 0.6);
        d[i] = d[i + 1] = d[i + 2] = boosted;
      }
      ctx.putImageData(frame, 0, 0);
      resolve(canvas);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function parseTroopsPreviewText(rawText) {
  // Extract March Queue X/Y -> max marches Y
  let maxMarches = null;
  const marchMatch = rawText.match(/March\s*Queue[\s\S]{0,25}?(\d+)\s*\/\s*(\d+)/i);
  if (marchMatch) {
    maxMarches = parseInt(marchMatch[2], 10);
  }

  // Match troop labels like "Apex Infantry", "Supreme Cavalry", "Apex Archer" followed by a count
  const entries = [];
  const pattern = /(Apex|Supreme|Royal|Elite|Veteran|Guard|Skilled|Trained|Militia|Recruit)?\s*(Infantry|Cavalry|Archers?)[\s:.\-–—]*([0-9][0-9,\.\s]{0,12})/gi;
  let m;
  while ((m = pattern.exec(rawText)) !== null) {
    const tierName = (m[1] || "Unknown").trim();
    const tierKey = tierName.toLowerCase();
    const rawType = m[2].toLowerCase();
    const type = rawType.startsWith("inf") ? "inf" : rawType.startsWith("cav") ? "cav" : "arc";

    // Take first number token on/after label (stops before next word)
    const numMatch = m[3].match(/^\s*([0-9][0-9,\.]*)/);
    if (!numMatch) continue;
    const count = parseInt(numMatch[1].replace(/[,\.\s]/g, ""), 10);
    if (!Number.isFinite(count) || count <= 0) continue;

    entries.push({
      tier: tierName,
      rank: TIER_WEIGHTS[tierKey] || 0,
      type,
      count,
    });
  }

  return { maxMarches, entries };
}

function applyParsedTroops(entries, maxMarches) {
  const topOnly = document.getElementById("ocr-top-tier-only")?.checked ?? true;
  const totals = { inf: 0, cav: 0, arc: 0 };

  ["inf", "cav", "arc"].forEach((type) => {
    const matching = entries.filter((e) => e.type === type);
    if (!matching.length) return;
    if (topOnly) {
      const bestRank = Math.max(...matching.map((e) => e.rank));
      totals[type] = matching
        .filter((e) => e.rank === bestRank)
        .reduce((sum, e) => sum + e.count, 0);
    } else {
      totals[type] = matching.reduce((sum, e) => sum + e.count, 0);
    }
  });

  if (totals.inf > 0) {
    state.calc.poolInf = totals.inf;
    document.getElementById("pool-inf").value = totals.inf;
  }
  if (totals.cav > 0) {
    state.calc.poolCav = totals.cav;
    document.getElementById("pool-cav").value = totals.cav;
  }
  if (totals.arc > 0) {
    state.calc.poolArc = totals.arc;
    document.getElementById("pool-arc").value = totals.arc;
  }
  if (maxMarches && maxMarches >= 1 && maxMarches <= 10) {
    state.calc.marches = maxMarches;
    document.getElementById("calc-marches").value = maxMarches;
  }

  saveCalcToStorage();
  recalc();
  return totals;
}

async function processTroopScreenshot(file) {
  const statusEl = document.getElementById("ocr-status");
  const debugWrap = document.getElementById("ocr-debug-wrap");
  const debugEl = document.getElementById("ocr-debug");

  if (!window.Tesseract) {
    statusEl.textContent = "Tesseract.js failed to load (check internet/CDN access).";
    return;
  }

  statusEl.textContent = "Preprocessing image & running OCR...";
  try {
    const canvas = await preprocessScreenshot(file);
    const { data } = await Tesseract.recognize(canvas, "eng", {
      logger: (m) => {
        if (m.status === "recognizing text") {
          statusEl.textContent = `Reading troops... ${Math.round(m.progress * 100)}%`;
        }
      },
    });

    const parsed = parseTroopsPreviewText(data.text);
    state.lastOcrEntries = parsed.entries;
    state.lastOcrMarches = parsed.maxMarches;

    const totals = applyParsedTroops(parsed.entries, parsed.maxMarches);
    const foundCount = parsed.entries.length;
    statusEl.textContent = foundCount
      ? `✅ Loaded ${fmt(totals.inf)} Inf / ${fmt(totals.cav)} Cav / ${fmt(totals.arc)} Arc${parsed.maxMarches ? ` · ${parsed.maxMarches} marches` : ""}`
      : "⚠️ Could not detect troop rows — try a full Troops Preview screenshot.";

    debugWrap.classList.remove("hidden");
    debugEl.textContent =
      `Parsed entries: ${JSON.stringify(parsed.entries)}
March Queue max: ${parsed.maxMarches ?? "not found"}

--- Raw OCR ---
${data.text.trim()}`;
  } catch (err) {
    statusEl.textContent = `❌ OCR error: ${err.message}`;
  }
}
