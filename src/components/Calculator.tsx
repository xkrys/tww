import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent } from "react";
import {
  buildLoadoutSummary,
  calculateBearTrap,
  DEFAULT_CALCULATOR_STATE,
  formatNumber,
  type CalculatorState,
} from "../domain/calculator";
import { getTroopTotals, parseTroopsPreviewText, type ParsedTroopEntry } from "../domain/ocr";

const STORAGE_KEY = "tww_bt_calc_v1";

function readSavedCalculator(): CalculatorState {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved && typeof saved === "object") {
      return { ...DEFAULT_CALCULATOR_STATE, ...saved };
    }
  } catch {
    // Storage can be unavailable in private browsing; the defaults remain usable.
  }
  return { ...DEFAULT_CALCULATOR_STATE };
}

function preprocessScreenshot(file: File): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const cropY = Math.round(image.height * 0.11);
        const cropHeight = Math.round(image.height * 0.75);
        const scale = image.width < 800 ? 2.5 : 1.5;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(cropHeight * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image preprocessing is unavailable in this browser.");
        context.drawImage(image, 0, cropY, image.width, cropHeight, 0, 0, canvas.width, canvas.height);

        const frame = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let index = 0; index < frame.data.length; index += 4) {
          const luminance = 0.299 * frame.data[index] + 0.587 * frame.data[index + 1] + 0.114 * frame.data[index + 2];
          const boosted = luminance < 135
            ? Math.max(0, luminance * 0.55)
            : Math.min(255, 190 + (luminance - 135) * 0.6);
          frame.data[index] = boosted;
          frame.data[index + 1] = boosted;
          frame.data[index + 2] = boosted;
        }
        context.putImageData(frame, 0, 0);
        resolve(canvas);
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("The selected image could not be opened."));
    };
    image.src = objectUrl;
  });
}

function getAppliedCalculator(
  current: CalculatorState,
  entries: ParsedTroopEntry[],
  maxMarches: number | null,
  topTierOnly: boolean,
): CalculatorState {
  const totals = getTroopTotals(entries, topTierOnly);
  return {
    ...current,
    poolInf: totals.inf > 0 ? totals.inf : current.poolInf,
    poolCav: totals.cav > 0 ? totals.cav : current.poolCav,
    poolArc: totals.arc > 0 ? totals.arc : current.poolArc,
    marches: maxMarches && maxMarches >= 1 && maxMarches <= 10 ? maxMarches : current.marches,
  };
}

interface CalculatorProps {
  active: boolean;
}

export function Calculator({ active }: CalculatorProps) {
  const [calculator, setCalculator] = useState(readSavedCalculator);
  const [topTierOnly, setTopTierOnly] = useState(true);
  const [parsedEntries, setParsedEntries] = useState<ParsedTroopEntry[] | null>(null);
  const [parsedMarches, setParsedMarches] = useState<number | null>(null);
  const [ocrStatus, setOcrStatus] = useState("");
  const [ocrDebug, setOcrDebug] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("Copy loadout");
  const fileInput = useRef<HTMLInputElement>(null);
  const result = useMemo(() => calculateBearTrap(calculator), [calculator]);
  const troopRows = [
    { label: "🛡️ Infantry", key: "inf" as const, pool: calculator.poolInf, need: result.idealNeed.inf, deployed: result.deployed.inf },
    { label: "🐎 Cavalry", key: "cav" as const, pool: calculator.poolCav, need: result.idealNeed.cav, deployed: result.deployed.cav },
    { label: "🏹 Archers", key: "arc" as const, pool: calculator.poolArc, need: result.idealNeed.arc, deployed: result.deployed.arc },
  ];
  const shortages = troopRows.filter((row) => row.pool < row.need).map((row) => row.label);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(calculator));
    } catch {
      // The calculator continues to work for the current session.
    }
  }, [calculator]);

  useEffect(() => {
    if (!active) return;
    const handlePaste = (event: ClipboardEvent) => {
      const image = [...(event.clipboardData?.items ?? [])]
        .find((item) => item.type.startsWith("image/"))?.getAsFile();
      if (image) void processImage(image);
    };
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [active, topTierOnly]);

  async function processImage(file: File) {
    if (!window.Tesseract) {
      setOcrStatus("Tesseract.js failed to load (check internet/CDN access).");
      return;
    }

    setOcrStatus("Preprocessing image & running OCR...");
    try {
      const canvas = await preprocessScreenshot(file);
      const { data } = await window.Tesseract.recognize(canvas, "eng", {
        logger: (message) => {
          if (message.status === "recognizing text") {
            setOcrStatus(`Reading troops... ${Math.round(message.progress * 100)}%`);
          }
        },
      });
      const parsed = parseTroopsPreviewText(data.text);
      setParsedEntries(parsed.entries);
      setParsedMarches(parsed.maxMarches);
      const totals = getTroopTotals(parsed.entries, topTierOnly);
      setCalculator((current) => getAppliedCalculator(current, parsed.entries, parsed.maxMarches, topTierOnly));
      setOcrStatus(parsed.entries.length
        ? `✅ Loaded ${formatNumber(totals.inf)} Inf / ${formatNumber(totals.cav)} Cav / ${formatNumber(totals.arc)} Arc${parsed.maxMarches ? ` · ${parsed.maxMarches} marches` : ""}`
        : "⚠️ Could not detect troop rows — try a full Troops Preview screenshot.");
      setOcrDebug(`Parsed entries: ${JSON.stringify(parsed.entries)}\nMarch Queue max: ${parsed.maxMarches ?? "not found"}\n\n--- Raw OCR ---\n${data.text.trim()}`);
    } catch (error) {
      setOcrStatus(`❌ OCR error: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  function updateNumber(key: keyof CalculatorState, event: ChangeEvent<HTMLInputElement>) {
    const value = Math.max(0, Number(event.currentTarget.value) || 0);
    setCalculator((current) => ({ ...current, [key]: value }));
  }

  function applyPreset(value: string) {
    const [ratioInf, ratioCav, ratioArc] = value.split(",").map(Number);
    setCalculator((current) => ({ ...current, ratioInf, ratioCav, ratioArc }));
  }

  function applyTierPreference(checked: boolean) {
    setTopTierOnly(checked);
    if (parsedEntries) {
      setCalculator((current) => getAppliedCalculator(current, parsedEntries, parsedMarches, checked));
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.classList.remove("dragover");
    const image = event.dataTransfer.files[0];
    if (image) void processImage(image);
  }

  function handleDropzoneKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.current?.click();
    }
  }

  async function copyLoadout() {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(buildLoadoutSummary(calculator));
      setCopyStatus("Copied!");
    } catch {
      setCopyStatus("Copy unavailable");
    }
    window.setTimeout(() => setCopyStatus("Copy loadout"), 2000);
  }

  function resetCalculator() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Resetting the in-memory values still works if storage is unavailable.
    }
    setCalculator({ ...DEFAULT_CALCULATOR_STATE });
  }

  return (
    <section id="tab-calculator" className={`panel${active ? " active" : ""}`} aria-labelledby="calculator-title">
      <div className="page-heading">
        <p className="eyebrow"><span className="eyebrow-line" /> PREPARE FOR BATTLE</p>
        <h1 id="calculator-title">Bear Trap <em>calculator.</em></h1>
        <p>Plan your rally and joiner marches. Your inputs stay on this device.</p>
      </div>
      <div className="calc-grid">
        <div className="card calc-inputs">
          <div className="card-heading"><div><p className="eyebrow">01 / YOUR FORMATION</p><h2>Set up your troops</h2></div></div>
          <p className="card-description">Enter your available troops and march capacities, or use a screenshot to help fill in troop counts.</p>
          <details className="ocr-section">
            <summary>Import a troops screenshot</summary>
            <p className="muted">Recognition runs in your browser. The OCR library and language files are downloaded from a third-party CDN.</p>
            <div
              className="ocr-dropzone"
              tabIndex={0}
              role="button"
              aria-label="Choose a troops screenshot"
              onClick={() => fileInput.current?.click()}
              onKeyDown={handleDropzoneKey}
              onDragOver={(event) => {
                event.preventDefault();
                event.currentTarget.classList.add("dragover");
              }}
              onDragLeave={(event) => event.currentTarget.classList.remove("dragover")}
              onDrop={handleDrop}
            >
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void processImage(file);
                  event.currentTarget.value = "";
                }}
              />
              <div>Choose, drop, or paste a screenshot</div>
              <div className="muted" role="status" aria-live="polite">{ocrStatus}</div>
            </div>
            <label className="checkbox-row">
              <input type="checkbox" checked={topTierOnly} onChange={(event) => applyTierPreference(event.currentTarget.checked)} />
              <span>Use highest tier only</span>
            </label>
            {ocrDebug && <details className="ocr-debug"><summary>Detected breakdown and OCR text</summary><pre className="ocr-pre">{ocrDebug}</pre></details>}
          </details>

          <h3 className="field-heading">March settings</h3>
          <NumberField id="calc-marches" label="Total marches" value={calculator.marches} min={1} max={10} onChange={(event) => updateNumber("marches", event)} />
          <NumberField id="calc-rally-cap" label="Own rally capacity" value={calculator.rallyCap} min={0} step={1000} onChange={(event) => updateNumber("rallyCap", event)} />
          <NumberField id="calc-join-cap" label="Joiner capacity, each" value={calculator.joinCap} min={0} step={1000} onChange={(event) => updateNumber("joinCap", event)} />

          <div className="field-heading-row"><h3 className="field-heading">Formation ratio</h3><span>INF / CAV / ARC</span></div>
          <div className="preset-group" aria-label="Formation presets">
            <button className="btn btn-small" type="button" onClick={() => applyPreset("10,10,80")}>10 / 10 / 80</button>
            <button className="btn btn-small" type="button" onClick={() => applyPreset("5,15,80")}>5 / 15 / 80</button>
            <button className="btn btn-small" type="button" onClick={() => applyPreset("10,20,70")}>10 / 20 / 70</button>
          </div>
          <div className="ratio-inputs">
            <NumberField id="ratio-inf" label="Infantry %" value={calculator.ratioInf} min={0} max={100} onChange={(event) => updateNumber("ratioInf", event)} />
            <NumberField id="ratio-cav" label="Cavalry %" value={calculator.ratioCav} min={0} max={100} onChange={(event) => updateNumber("ratioCav", event)} />
            <NumberField id="ratio-arc" label="Archers %" value={calculator.ratioArc} min={0} max={100} onChange={(event) => updateNumber("ratioArc", event)} />
          </div>
          {result.ratioSum !== 100 && <p className="warning">Ratios must add up to 100% (currently {result.ratioSum}%).</p>}

          <h3 className="field-heading">Available troops</h3>
          <NumberField id="pool-inf" label="Infantry" value={calculator.poolInf} min={0} step={1000} onChange={(event) => updateNumber("poolInf", event)} />
          <NumberField id="pool-cav" label="Cavalry" value={calculator.poolCav} min={0} step={1000} onChange={(event) => updateNumber("poolCav", event)} />
          <NumberField id="pool-arc" label="Archers" value={calculator.poolArc} min={0} step={1000} onChange={(event) => updateNumber("poolArc", event)} />
          <button className="btn btn-ghost" type="button" onClick={resetCalculator}>Reset calculator</button>
        </div>

        <div className="calc-results">
          <div className="card">
            <div className="card-heading"><div><p className="eyebrow">02 / YOUR LOADOUT</p><h2>Ready to rally</h2></div><button className="btn btn-small" type="button" onClick={() => void copyLoadout()}>{copyStatus}</button></div>
            <p className="scroll-hint">Swipe the table to see all columns →</p>
            <div className="table-wrap" tabIndex={0} aria-label="March loadout, scroll horizontally">
              <table>
                <thead><tr><th>March</th><th className="num">Infantry</th><th className="num">Cavalry</th><th className="num">Archers</th><th className="num">Total</th><th className="num">Fill</th></tr></thead>
                <tbody>
                  <MarchRow label="Own Rally (×1)" troops={result.rally} capacity={calculator.rallyCap} />
                  {result.joiners > 0 && <MarchRow label={`Joiner March (×${result.joiners})`} troops={result.joiner} capacity={calculator.joinCap} />}
                </tbody>
              </table>
            </div>
            <p className="hint" aria-live="polite">
              {calculator.rallyCap === 0 && calculator.joinCap === 0
                ? "Enter your march capacities and troop counts to calculate a loadout."
                : shortages.length
                  ? `Bottleneck: ${shortages.join(", ")} below ideal target across ${result.totalMarches} marches — marches scaled evenly to avoid running dry.`
                  : `All ${result.totalMarches} marches can deploy at 100% of your target ratio.`}
            </p>
          </div>
          <div className="card">
            <div className="card-heading"><div><p className="eyebrow">03 / YOUR RESERVES</p><h2>Troop breakdown</h2></div></div>
            <p className="scroll-hint">Swipe the table to see all columns →</p>
            <div className="table-wrap" tabIndex={0} aria-label="Troop reserves, scroll horizontally">
              <table>
                <thead><tr><th>Troops</th><th className="num">Available</th><th className="num">Ideal need</th><th className="num">Deployed</th><th className="num">Remaining</th></tr></thead>
                <tbody>{troopRows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.label}</td>
                    <td className="num">{formatNumber(row.pool)}</td>
                    <td className="num">{formatNumber(row.need)}</td>
                    <td className="num"><strong>{formatNumber(row.deployed)}</strong></td>
                    <td className="num">{formatNumber(Math.max(0, row.pool - row.deployed))}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </div>
          <div className="card tip-card"><p className="eyebrow">A LITTLE REMINDER</p><h2>Make every march count.</h2><p>Prioritize high-tier archers for Bear Trap. Double-check your hero choices and formation before joining a rally.</p></div>
        </div>
      </div>
    </section>
  );
}

interface NumberFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max?: number;
  step?: number;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

function NumberField({ id, label, value, min, max, step, onChange }: NumberFieldProps) {
  return (
    <div className="form-row">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min={min} max={max} step={step} inputMode="numeric" value={value} onChange={onChange} />
    </div>
  );
}

interface MarchRowProps {
  label: string;
  troops: { inf: number; cav: number; arc: number; total: number };
  capacity: number;
}

function MarchRow({ label, troops, capacity }: MarchRowProps) {
  const fill = capacity > 0 ? Math.round((troops.total / capacity) * 100) : 0;
  return (
    <tr>
      <td><strong>{label}</strong></td>
      <td className="num">{formatNumber(troops.inf)}</td>
      <td className="num">{formatNumber(troops.cav)}</td>
      <td className="num">{formatNumber(troops.arc)}</td>
      <td className="num"><strong>{formatNumber(troops.total)}</strong></td>
      <td className="num">{fill}%</td>
    </tr>
  );
}
