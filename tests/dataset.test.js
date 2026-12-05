import test from "node:test";
import assert from "node:assert/strict";
import { buildDataset, SEMESTRES } from "../src/domain/dataset.js";
import { findCyclesFromEdges } from "../src/domain/cycles.js";

const dataset = buildDataset({ seed: 20260709, students: 5000 });

test("le volume respecte la fiche du sujet", () => {
  assert.equal(dataset.stats.etudiants, 5000);
  assert.equal(dataset.stats.ues, 300);
  assert.equal(dataset.stats.notes, 200000);
});

test("le jeu de donnees est reproductible a graine egale", () => {
  const autre = buildDataset({ seed: 20260709, students: 200 });
  assert.deepEqual(autre.students[0], dataset.students[0]);
  assert.deepEqual(autre.ues.map((ue) => ue.code), dataset.ues.map((ue) => ue.code));
});

test("une graine differente change les donnees", () => {
  const autre = buildDataset({ seed: 12345, students: 50 });
  assert.notDeepEqual(autre.students[0], dataset.students[0]);
});

test("les prerequis existent et pointent vers un semestre anterieur", () => {
  const index = new Map(dataset.ues.map((ue) => [ue.code, ue]));
  for (const ue of dataset.ues) {
    for (const code of ue.prerequis) {
      const prerequis = index.get(code);
      assert.ok(prerequis, `prerequis ${code} inconnu de ${ue.code}`);
      assert.equal(prerequis.filiere, ue.filiere);
      assert.ok(
        SEMESTRES.indexOf(prerequis.semestre) < SEMESTRES.indexOf(ue.semestre),
        `${code} doit preceler ${ue.code}`,
      );
    }
  }
});

test("la maquette generee ne contient aucun cycle", () => {
  const edges = dataset.ues.flatMap((ue) => ue.prerequis.map((code) => ({ from: code, to: ue.code })));
  assert.deepEqual(findCyclesFromEdges(edges), []);
});

test("les notes sont coherentes (0..20, valide = note >= 10)", () => {
  const etudiant = dataset.students[0];
  for (const semestre of etudiant.semestres) {
    for (const ue of semestre.ues) {
      assert.ok(ue.note >= 0 && ue.note <= 20);
      assert.equal(ue.valide, ue.note >= 10);
    }
  }
});

test("les dossiers portent une version initiale et une moyenne", () => {
  const etudiant = dataset.students[10];
  assert.equal(etudiant.version, 1);
  assert.equal(typeof etudiant.moyenneGenerale, "number");
  assert.equal(etudiant.semestres.length, 5);
  assert.equal(etudiant.semestres[0].ues.length, 8);
});
