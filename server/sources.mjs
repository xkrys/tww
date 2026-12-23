const MIGHTPULSE_URL = "https://api.mightpulse.com/v1";
const JEABSLIST_URL = "https://jeabslist.com/api/v1";

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is required`);
  return value.trim();
}

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function waitSeconds(value, fallback, min, max) {
  const parsed = number(value);
  return Math.min(max, Math.max(min, parsed ?? fallback));
}

async function requestJson(url, apiKey, { fetchImpl, sleep }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
      });
    } catch {
      throw new Error("Source request failed");
    }

    let json;
    try {
      json = await response.json();
    } catch {
      throw new Error(`Source returned invalid JSON (HTTP ${response.status})`);
    }

    if (response.ok && response.status !== 202) return json;
    const retryable = response.status === 202 || response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 3) throw new Error(`Source request failed (HTTP ${response.status})`);
    const retry = response.headers.get("retry-after") ?? json.retry_after_sec ?? json.retry_after ?? json.data?.retry_after;
    await sleep(waitSeconds(retry, response.status >= 500 ? 2 * (attempt + 1) : 5, 2, 65) * 1000);
  }
}

function dependencies(options) {
  return { fetchImpl: options.fetchImpl ?? fetch, sleep: options.sleep ?? delay };
}

function memberRows(json) {
  const data = json.data ?? json;
  return Array.isArray(data) ? data : Array.isArray(data.members) ? data.members : Array.isArray(json.members) ? json.members : [];
}

function mightPulseMember(raw) {
  const player = raw.player ?? {};
  const base = raw.base ?? {};
  const sources = [raw, player, base, raw.profile ?? {}, raw.stats ?? {}];
  const first = (keys) => {
    for (const source of sources) {
      for (const key of keys) {
        if (source[key] !== undefined && source[key] !== null && source[key] !== "") return source[key];
      }
    }
    return null;
  };
  let coordinates = null;
  for (const source of sources) {
    const location = source.coords ?? source.location ?? source.position ?? source;
    const x = number(location.x ?? location.map_x ?? location.pos_x ?? location.coord_x ?? source.x ?? source.map_x);
    const y = number(location.y ?? location.map_y ?? location.pos_y ?? location.coord_y ?? source.y ?? source.map_y);
    if (x !== null && y !== null) {
      coordinates = { x: Math.round(x), y: Math.round(y) };
      break;
    }
    const match = String(source.map_location ?? "").match(/X:\s*(-?\d+)\s*Y:\s*(-?\d+)/i);
    if (match) {
      coordinates = { x: Number(match[1]), y: Number(match[2]) };
      break;
    }
  }
  return {
    id: String(first(["governor_id", "fid"]) ?? ""),
    name: String(first(["nick_name", "nickname", "name"]) ?? ""),
    role: first(["alliance_rank", "alliance_rank_label"]),
    townCenterLevel: number(first(["town_center_level"])),
    power: number(first(["power"])),
    kills: number(first(["kills"])),
    troops: first(["troops"]),
    coordinates,
    ageSeconds: number(first(["age_seconds"])),
  };
}

export async function fetchMightPulse(options) {
  const kingdomId = encodeURIComponent(required(options.kingdomId, "kingdomId"));
  const allianceTag = encodeURIComponent(required(options.allianceTag, "allianceTag"));
  const apiKey = required(options.apiKey, "apiKey");
  const deps = dependencies(options);
  const base = `${MIGHTPULSE_URL}/alliances/${kingdomId}/${allianceTag}`;
  const age = Math.round(waitSeconds(options.maxAgeSeconds, 60, 60, 604800));
  const wait = Math.round(waitSeconds(options.waitSeconds, 0, 0, 60));
  const include = options.membersBase ? "members_base" : "members_full";
  let json = await requestJson(`${base}?include=info,roster,${include}&max_age=${age}${wait ? `&wait=${wait}` : ""}`, apiKey, deps);
  const members = new Map();
  const add = (payload) => {
    const wrapper = payload.data ?? payload;
    for (const row of memberRows(payload)) {
      const id = mightPulseMember(row).id;
      if (id) {
        const previous = members.get(id) ?? {};
        members.set(id, { ...previous, ...row, age_seconds: row.age_seconds ?? wrapper.age_seconds ?? payload.age_seconds ?? previous.age_seconds });
      }
    }
  };
  add(json);
  let body = json.data ?? json;
  let pending = Math.max(0, number(body.members_pending ?? json.members_pending) ?? 0);
  for (let poll = 0; pending > 0 && poll < 3; poll++) {
    await deps.sleep(waitSeconds(body.retry_after ?? json.retry_after, 10, 3, 65) * 1000);
    json = await requestJson(`${base}?include=info,roster`, apiKey, deps);
    body = json.data ?? json;
    add(json);
    pending = Math.max(0, number(body.members_pending ?? json.members_pending) ?? 0);
  }
  return { source: "MightPulse", members: [...members.values()].map(mightPulseMember), pendingCount: pending };
}

export async function fetchJeabslistMembers(options) {
  const kingdomId = encodeURIComponent(required(options.kingdomId, "kingdomId"));
  const allianceId = encodeURIComponent(required(options.allianceId, "allianceId"));
  const apiKey = required(options.apiKey, "apiKey");
  const json = await requestJson(`${JEABSLIST_URL}/alliances/${allianceId}?kid=${kingdomId}`, apiKey, dependencies(options));
  return {
    source: "Jeabslist",
    members: memberRows(json).filter((row) => row.id !== null && row.id !== undefined && String(row.id).trim()).map((row) => ({
      id: String(row.id), name: String(row.name ?? ""), role: row.rank ?? null,
      townCenterLevel: number(row.town_hall_level), power: number(row.power),
      updatedAt: row.updated_at ?? null,
    })),
  };
}

export async function fetchJeabslistMap(options) {
  const kingdomId = encodeURIComponent(required(options.kingdomId, "kingdomId"));
  const apiKey = required(options.apiKey, "apiKey");
  const x = number(options.x), y = number(options.y), radius = number(options.radius);
  if (x === null || y === null || radius === null || radius < 0 || radius > 30) {
    throw new Error("Map coordinates and radius from 0 to 30 are required");
  }
  const deps = dependencies(options);
  const base = `${JEABSLIST_URL}/kingdoms/${kingdomId}/map?x=${Math.round(x)}&y=${Math.round(y)}&r=${Math.round(radius)}`;
  let json = await requestJson(`${base}${options.refresh ? "&refresh=1" : ""}`, apiKey, deps);
  for (let poll = 0; json.refreshing === true && poll < 3; poll++) {
    await deps.sleep(waitSeconds(json.retry_after_sec, 5, 2, 30) * 1000);
    json = await requestJson(`${base}&cached=1`, apiKey, deps);
  }
  return {
    source: "Jeabslist",
    observedAt: json.observed_at ?? null,
    truncated: Boolean(json.truncated),
    refreshing: json.refreshing === true,
    entities: Array.isArray(json.entities) ? json.entities : [],
  };
}
