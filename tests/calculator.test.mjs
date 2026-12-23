import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = (await readFile(new URL("../app.js", import.meta.url), "utf8")).replace("\ninit();", "");
const context = vm.createContext({});
vm.runInContext(source, context);

test("screenshot text extracts troop counts and march queue", () => {
  const parsed = vm.runInContext(
    "parseTroopsPreviewText('March Queue 2/6\\nApex Infantry 97,528\\nApex Cavalry 78,579\\nApex Archer 128,568')",
    context,
  );
  assert.equal(parsed.maxMarches, 6);
  assert.deepEqual(Array.from(parsed.entries, ({ type, count }) => ({ type, count })), [
    { type: "inf", count: 97528 },
    { type: "cav", count: 78579 },
    { type: "arc", count: 128568 },
  ]);
});

test("calculator respects available troops when splitting marches", () => {
  vm.runInContext("Object.assign(state.calc, {marches: 2, rallyCap: 100, joinCap: 100, ratioInf: 10, ratioCav: 10, ratioArc: 80, poolInf: 20, poolCav: 20, poolArc: 80})", context);
  const result = vm.runInContext("computeBearTrap()", context);
  assert.equal(result.joiners, 1);
  assert.equal(result.deployed.inf, 20);
  assert.equal(result.deployed.cav, 20);
  assert.equal(result.deployed.arc, 80);
});
