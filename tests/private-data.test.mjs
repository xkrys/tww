import test from "node:test";
import assert from "node:assert/strict";
import { mergeRosterSources, normalizeMapEntities } from "../server/private-data.mjs";

test("roster sources merge by player ID and prefer non-empty MightPulse values", () => {
  const members = mergeRosterSources(
    [
      { id: "7", name: "Example", role: "R4", power: 12 },
      { id: "8", name: "Other" },
      { name: "Missing ID" },
    ],
    [
      { id: "7", name: "Example Updated", role: null, coordinates: { x: 4, y: 9 } },
      { id: "9", name: "New" },
    ],
  );

  assert.deepEqual(members, [
    {
      id: "7",
      sources: ["Jeabslist", "MightPulse"],
      name: "Example Updated",
      role: "R4",
      power: 12,
      coordinates: { x: 4, y: 9 },
    },
    { id: "8", sources: ["Jeabslist"], name: "Other" },
    { id: "9", sources: ["MightPulse"], name: "New" },
  ]);
});

test("map normalization accepts supported coordinate shapes and drops unusable rows", () => {
  assert.deepEqual(
    normalizeMapEntities([
      { id: 2, type: "city", coordinates: { x: "3.6", y: 4 } },
      { type: "bear-trap", position: { map_x: 5, map_y: 6 } },
      { type: "unknown", x: 1 },
      null,
    ]),
    [
      { id: "2", entity_type: "city", x: 4, y: 4 },
      { id: "bear-trap:5:6:1", entity_type: "bear-trap", x: 5, y: 6 },
    ],
  );
});
