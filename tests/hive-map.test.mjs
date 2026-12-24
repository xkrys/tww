import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HiveMap, mapPoints } from "../src/components/HiveMap.tsx";
import { emptyPrivateData } from "../src/lib/private-data.ts";

test("map uses only valid player, landmark, and assigned coordinates", () => {
  const data = emptyPrivateData("ready");
  data.roster.rows = [
    { id: "1", governor_name: "Player", coordinates: { x: 12, y: 34 } },
    { id: "2", governor_name: "Unknown", coordinates: null },
  ];
  data.hiveEntities.rows = [{ id: "Hall", entity_type: "alliance_hall", x: 50, y: 60 }];
  data.hiveAssignments.rows = [{ player_id: "1", governor_name: "Player", assigned_x: 70, assigned_y: 80 }];
  const points = mapPoints(data);
  assert.deepEqual(points.map(({ label, x, y, category }) => ({ label, x, y, category })), [
    { label: "Hall", x: 50, y: 60, category: "landmark" },
    { label: "Player", x: 70, y: 80, category: "assignment" },
    { label: "Player", x: 12, y: 34, category: "player" },
  ]);
  const markup = renderToStaticMarkup(createElement(HiveMap, { data }));
  assert.match(markup, /Player.*Alliance player \(12, 34\)/);
  assert.match(markup, /Hall.*alliance hall \(50, 60\)/);
  assert.match(markup, /Grass is decorative, not terrain data/);
  assert.doesNotMatch(markup, /Unknown/);
});

test("map explains empty, failed, and partially loaded data", () => {
  const data = emptyPrivateData("ready");
  assert.match(renderToStaticMarkup(createElement(HiveMap, { data })), /No mapped locations/);
  data.hiveEntities.status = "error";
  assert.match(renderToStaticMarkup(createElement(HiveMap, { data })), /Map data could not be loaded/);
  data.roster.rows = [{ id: "1", governor_name: "Player", coordinates: { x: 1, y: 2 } }];
  assert.match(renderToStaticMarkup(createElement(HiveMap, { data })), /map may be incomplete/);
});
