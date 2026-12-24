import { useEffect, useMemo, useRef, useState } from "react";
import type { PrivateDataSnapshot } from "../lib/private-data";

type MapPoint = { key: string; label: string; kind: string; x: number; y: number; category: "player" | "landmark" | "assignment" };

function coordinates(value: unknown): { x: number; y: number } | null {
  if (!value || typeof value !== "object" || !("x" in value) || !("y" in value)) return null;
  return typeof value.x === "number" && Number.isFinite(value.x) && typeof value.y === "number" && Number.isFinite(value.y)
    ? { x: value.x, y: value.y } : null;
}

function labelType(value: string) {
  return value.replace(/[_-]+/g, " ");
}

function landmarkGlyph(kind: string) {
  if (kind.includes("hall") || kind.includes("city")) return "M-7 0L0-6 7 0M-5-1V6H5V-1";
  if (kind.includes("trap")) return "M-6 0H6M0-6V6M-4-4L4 4M4-4L-4 4";
  if (kind.includes("mine")) return "M-7 5L-2-2 1 1 4-4 8 5Z";
  if (kind.includes("resource")) return "M0-7L6 0 0 7 -6 0Z";
  return "M-5 7V-7M-5-7H6L3-3H-5";
}

export function mapPoints(data: PrivateDataSnapshot): MapPoint[] {
  const players = data.roster.rows.flatMap((row) => {
    const position = coordinates(row.coordinates);
    return position ? [{ key: `player-${row.id}`, label: row.governor_name, kind: "Alliance player", category: "player" as const, ...position }] : [];
  });
  const entities = data.hiveEntities.rows.flatMap((row) => {
    const position = coordinates(row);
    return position ? [{ key: `entity-${row.id}`, label: row.id, kind: labelType(row.entity_type), category: "landmark" as const, ...position }] : [];
  });
  const assignments = data.hiveAssignments.rows.flatMap((row) => {
    const position = coordinates({ x: row.assigned_x, y: row.assigned_y });
    return position ? [{ key: `assignment-${row.player_id}`, label: row.governor_name, kind: "Assigned position", category: "assignment" as const, ...position }] : [];
  });
  return [...entities, ...assignments, ...players];
}

function layoutPoints(points: MapPoint[]) {
  if (!points.length) return [];
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(880 / Math.max(maxX - minX, 1), 580 / Math.max(maxY - minY, 1));
  const left = (1000 - (maxX - minX) * scale) / 2;
  const top = (700 - (maxY - minY) * scale) / 2;
  return points.map((point) => ({ ...point, drawX: left + (point.x - minX) * scale, drawY: top + (point.y - minY) * scale }));
}

export function HiveMap({ data }: { data: PrivateDataSnapshot }) {
  const [selectedKey, setSelectedKey] = useState("");
  const mapFrame = useRef<HTMLDivElement>(null);
  const points = useMemo(() => mapPoints(data), [data]);
  const plotted = useMemo(() => layoutPoints(points), [points]);
  const selected = points.find((point) => point.key === selectedKey);
  const panels = [data.roster, data.hiveEntities, data.hiveAssignments];
  const loading = panels.some((panel) => panel.status === "loading");
  const locked = panels.some((panel) => panel.status === "locked");
  const failed = panels.some((panel) => panel.status === "error");

  useEffect(() => {
    const frame = mapFrame.current;
    const marker = frame?.querySelector(".map-marker.selected");
    if (!frame || !marker) return;
    const frameBounds = frame.getBoundingClientRect();
    const markerBounds = marker.getBoundingClientRect();
    if (markerBounds.left < frameBounds.left || markerBounds.right > frameBounds.right) {
      frame.scrollLeft += (markerBounds.left + markerBounds.right - frameBounds.left - frameBounds.right) / 2;
    }
  }, [selectedKey, plotted]);

  return (
    <div className="card hive-map-card">
      <div className="card-heading">
        <div><p className="eyebrow">ALLIANCE TERRITORY</p><h2>Hive map</h2></div>
        <span className="hive-map-count">{points.length} mapped locations</span>
      </div>
      <p className="card-description">Player and landmark positions come from the synced alliance data. Grass is decorative, not terrain data.</p>
      {locked ? <p className="muted">Sign in with Discord to view the private map.</p>
        : loading ? <p className="muted" role="status">Loading the map…</p>
        : points.length === 0 ? <p className="muted">{failed ? "Map data could not be loaded. Try again later or contact council." : "No mapped locations are available yet. Ask council to sync the roster and map."}</p>
        : (
          <>
            {failed && <p className="warning" role="status">Some map data could not be loaded; the map may be incomplete.</p>}
            <div className="hive-map-legend" aria-label="Map legend">
              <span><i className="legend-player" />Player</span>
              <span><i className="legend-landmark" />Map landmark</span>
              <span><i className="legend-assignment" />Assigned position</span>
            </div>
            <p className="hive-map-hint">Swipe sideways to explore the map on a small screen.</p>
            <div className="hive-map-frame" tabIndex={0} role="region" aria-label="Scrollable map" ref={mapFrame}>
              <svg className="hive-map" viewBox="0 0 1000 700" aria-hidden="true">
                <defs>
                  <pattern id="grass-grid" width="56" height="56" patternUnits="userSpaceOnUse">
                    <path d="M0 56H56M56 0V56" fill="none" stroke="#a8d7b1" strokeOpacity=".12" />
                    <path d="M12 38l3-7 2 7m20-20 2-5 2 5" fill="none" stroke="#91bc91" strokeOpacity=".23" strokeWidth="2" />
                  </pattern>
                </defs>
                <rect width="1000" height="700" fill="#173c36" />
                <rect width="1000" height="700" fill="url(#grass-grid)" />
                {plotted.map((point) => (
                  <g key={point.key} className={`map-marker map-marker-${point.category}${point.key === selectedKey ? " selected" : ""}`}
                    transform={`translate(${point.drawX} ${point.drawY})`} onClick={() => setSelectedKey(point.key)}>
                    <title>{`${point.label} — ${point.kind} (${point.x}, ${point.y})`}</title>
                    <circle r="23" fill="transparent" stroke="none" />
                    {point.category === "landmark"
                      ? <><rect x="-12" y="-12" width="24" height="24" rx="5" /><path d={landmarkGlyph(point.kind)} fill="none" stroke="#38270e" strokeWidth="2" /></>
                      : point.category === "assignment"
                        ? <path d="M0 -14L14 0 0 14 -14 0Z" />
                        : <><circle r="12" /><path d="M-7 0L0-6 7 0M-5-1V6H5V-1" fill="none" stroke="#083c36" strokeWidth="2" /></>}
                  </g>
                ))}
              </svg>
            </div>
            <div className="map-details">
              <label htmlFor="map-location">Explore a location</label>
              <select id="map-location" value={selectedKey} onChange={(event) => setSelectedKey(event.target.value)}>
                <option value="">Select a player or landmark</option>
                {points.map((point) => <option key={point.key} value={point.key}>{point.label} — {point.kind} ({point.x}, {point.y})</option>)}
              </select>
              <p role="status">{selected ? <><strong>{selected.label}</strong> · {selected.kind} · X {selected.x}, Y {selected.y}</> : "Select a marker on the map or choose a location from the list."}</p>
            </div>
          </>
        )}
    </div>
  );
}
