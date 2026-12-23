function optionalNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function mergeRosterSources(jeabslistMembers, mightPulseMembers) {
  const members = new Map();

  for (const [source, rows] of [
    ["Jeabslist", jeabslistMembers],
    ["MightPulse", mightPulseMembers],
  ]) {
    for (const row of rows) {
      const id = String(row.id ?? "").trim();
      if (!id) continue;

      const previous = members.get(id) ?? { id, sources: [] };
      const merged = { ...previous };
      for (const key of ["name", "role", "townCenterLevel", "power", "kills", "troops", "coordinates", "ageSeconds", "updatedAt"]) {
        const value = row[key];
        if (value !== null && value !== undefined && value !== "") merged[key] = value;
      }
      if (!merged.sources.includes(source)) merged.sources.push(source);
      members.set(id, merged);
    }
  }

  return [...members.values()];
}

export function normalizeMapEntities(entities) {
  return entities.flatMap((entity, index) => {
    if (!entity || typeof entity !== "object" || Array.isArray(entity)) return [];

    const position = entity.coords ?? entity.coordinates ?? entity.position ?? entity;
    const x = optionalNumber(position.x ?? position.map_x);
    const y = optionalNumber(position.y ?? position.map_y);
    if (x === null || y === null) return [];

    const entityType = String(entity.type ?? entity.entity_type ?? "unknown").slice(0, 60);
    const suppliedId = entity.id ?? entity.entity_id ?? entity.fid;
    const id = String(suppliedId ?? `${entityType}:${Math.round(x)}:${Math.round(y)}:${index}`).slice(0, 200);
    return [{ id, entity_type: entityType, x: Math.round(x), y: Math.round(y) }];
  });
}
