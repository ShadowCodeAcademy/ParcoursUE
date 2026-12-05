import test from "node:test";
import assert from "node:assert/strict";
import { findCyclesFromEdges } from "../src/domain/cycles.js";

test("un DAG ne produit aucun cycle", () => {
  const cycles = findCyclesFromEdges([
    { from: "A", to: "B" },
    { from: "B", to: "C" },
    { from: "A", to: "C" },
  ]);
  assert.deepEqual(cycles, []);
});

test("un cycle simple est detecte", () => {
  const cycles = findCyclesFromEdges([
    { from: "S6", to: "S1" },
    { from: "S1", to: "S2" },
    { from: "S2", to: "S6" },
  ]);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0].cycle, ["S1", "S2", "S6", "S1"]);
  assert.equal(cycles[0].longueur, 3);
});

test("un cycle sur soi-meme est detecte", () => {
  const cycles = findCyclesFromEdges([{ from: "A", to: "A" }]);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0].cycle, ["A", "A"]);
});

test("la limite de cycles est respectee", () => {
  const edges = [];
  for (let i = 0; i < 10; i += 1) {
    edges.push({ from: `A${i}`, to: `B${i}` }, { from: `B${i}`, to: `A${i}` });
  }
  assert.equal(findCyclesFromEdges(edges, 3).length, 3);
});
