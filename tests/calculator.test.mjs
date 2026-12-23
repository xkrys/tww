import test from "node:test";
import assert from "node:assert/strict";
import { calculateBearTrap, DEFAULT_CALCULATOR_STATE } from "../src/domain/calculator.ts";
import { parseTroopsPreviewText } from "../src/domain/ocr.ts";

test("screenshot text extracts troop counts and march queue", () => {
  const parsed = parseTroopsPreviewText(
    "March Queue 2/6\nApex Infantry 97,528\nApex Cavalry 78,579\nApex Archer 128,568",
  );
  assert.equal(parsed.maxMarches, 6);
  assert.deepEqual(parsed.entries.map(({ type, count }) => ({ type, count })), [
    { type: "inf", count: 97528 },
    { type: "cav", count: 78579 },
    { type: "arc", count: 128568 },
  ]);
});

test("calculator respects available troops when splitting marches", () => {
  const result = calculateBearTrap({
    ...DEFAULT_CALCULATOR_STATE,
    marches: 2,
    rallyCap: 100,
    joinCap: 100,
    ratioInf: 10,
    ratioCav: 10,
    ratioArc: 80,
    poolInf: 20,
    poolCav: 20,
    poolArc: 80,
  });
  assert.equal(result.joiners, 1);
  assert.equal(result.deployed.inf, 20);
  assert.equal(result.deployed.cav, 20);
  assert.equal(result.deployed.arc, 80);
});
