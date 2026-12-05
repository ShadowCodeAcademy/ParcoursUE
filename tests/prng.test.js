import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32, createRandom } from "../src/domain/prng.js";

test("la meme graine produit la meme suite", () => {
  const a = mulberry32(20260709);
  const b = mulberry32(20260709);
  const suiteA = Array.from({ length: 20 }, () => a());
  const suiteB = Array.from({ length: 20 }, () => b());
  assert.deepEqual(suiteA, suiteB);
});

test("deux graines differentes produisent des suites differentes", () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  assert.notEqual(a(), b());
});

test("les tirages restent dans les bornes demandees", () => {
  const random = createRandom(42);
  for (let i = 0; i < 500; i += 1) {
    const valeur = random.normal(10.5, 3, 0, 20);
    assert.ok(valeur >= 0 && valeur <= 20);
    const entier = random.int(1, 5);
    assert.ok(entier >= 1 && entier <= 5);
  }
});

test("shuffle conserve les elements et ne modifie pas la source", () => {
  const random = createRandom(7);
  const source = [1, 2, 3, 4, 5];
  const melange = random.shuffle(source);
  assert.deepEqual([...melange].sort((a, b) => a - b), source);
  assert.deepEqual(source, [1, 2, 3, 4, 5]);
});
