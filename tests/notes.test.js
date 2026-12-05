import test from "node:test";
import assert from "node:assert/strict";
import {
  weightedAverage,
  isPassed,
  semesterAverage,
  overallAverage,
  creditsValidated,
  round2,
} from "../src/domain/notes.js";

test("weightedAverage applique les coefficients", () => {
  const note = weightedAverage([
    { type: "CC", note: 10, coef: 0.4 },
    { type: "TP", note: 14, coef: 0.2 },
    { type: "Examen", note: 16, coef: 0.4 },
  ]);
  // (10*0,4 + 14*0,2 + 16*0,4) = 13,2
  assert.equal(note, 13.2);
});

test("weightedAverage renvoie null sans evaluation", () => {
  assert.equal(weightedAverage([]), null);
  assert.equal(weightedAverage(null), null);
});

test("isPassed utilise le seuil de 10", () => {
  assert.equal(isPassed(10), true);
  assert.equal(isPassed(9.99), false);
  assert.equal(isPassed(null), false);
});

test("semesterAverage pondere par les credits", () => {
  const moyenne = semesterAverage({
    ues: [
      { code: "A", note: 12, credits: 6 },
      { code: "B", note: 8, credits: 4 },
      { code: "C", note: null, credits: 5 },
    ],
  });
  assert.equal(moyenne, 10.4);
});

test("overallAverage agrege tous les semestres", () => {
  const semestres = [
    { ues: [{ code: "A", note: 12, credits: 6 }, { code: "B", note: 8, credits: 4 }] },
    { ues: [{ code: "C", note: 16, credits: 5 }] },
  ];
  // (12*6 + 8*4 + 16*5) / (6 + 4 + 5) = 184 / 15 = 12,27
  assert.equal(overallAverage(semestres), 12.27);
});

test("creditsValidated ne compte que les UE validees", () => {
  const credits = creditsValidated([
    { ues: [{ code: "A", note: 12, credits: 6, valide: true }, { code: "B", note: 8, credits: 4, valide: false }] },
    { ues: [{ code: "C", note: 10, credits: 5, valide: true }] },
  ]);
  assert.equal(credits, 11);
});

test("round2 arrondit au centieme", () => {
  assert.equal(round2(10.555), 10.56);
  assert.equal(round2(null), null);
});
