import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { connectMongo, closeMongo, students } from "../src/db/mongo.js";
import { connectNeo4j, closeNeo4j, run } from "../src/db/neo4j.js";

/**
 * Tests d'integration : ils exigent les deux bases demarrees et le jeu de
 * donnees charge.
 *
 *   RUN_INTEGRATION=1 docker compose exec api npm run test:integration
 */
const ENABLED = process.env.RUN_INTEGRATION === "1";

let server;
let baseUrl;
let matricule;
let ueCode;

before(async () => {
  if (!ENABLED) return;
  await connectMongo({ retries: 5 });
  await connectNeo4j({ retries: 5 });

  const [etudiant] = await students().find({}, { projection: { matricule: 1, semestres: 1 } }).limit(1).toArray();
  matricule = etudiant.matricule;
  ueCode = etudiant.semestres[0].ues[0].code;

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!ENABLED) return;
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeMongo();
  await closeNeo4j();
});

test("Q1 - releve d'un etudiant", { skip: !ENABLED }, async () => {
  const response = await fetch(`${baseUrl}/api/students/${matricule}/releve`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.matricule, matricule);
  assert.ok(body.semestres.length >= 1);
  assert.equal(typeof body.moyenneGenerale, "number");
});

test("Q2 - prerequis d'une UE", { skip: !ENABLED }, async () => {
  const response = await fetch(`${baseUrl}/api/ues/${ueCode}/prerequis`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ue.code, ueCode);
  assert.ok(Array.isArray(body.directs));
});

test("Q7 - controle d'inscription", { skip: !ENABLED }, async () => {
  const response = await fetch(`${baseUrl}/api/inscriptions/verifier`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ matricule, code: ueCode }),
  });
  assert.ok([200, 403].includes(response.status));
  const body = await response.json();
  assert.equal(body.ue.code, ueCode);
  assert.equal(typeof body.autorise, "boolean");
});

test("E5 - la seconde saisie avec la meme version est rejetee (409)", { skip: !ENABLED }, async () => {
  const courant = await fetch(`${baseUrl}/api/notes/${matricule}/${ueCode}`).then((r) => r.json());
  const payload = (note) =>
    fetch(`${baseUrl}/api/notes`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.API_KEY || "dev-api-key" },
      body: JSON.stringify({ matricule, code: ueCode, note, version: courant.version }),
    }).then((r) => r.status);

  const [premier, second] = await Promise.all([payload(12), payload(16)]);
  const statuts = [premier, second].sort();
  assert.deepEqual(statuts, [200, 409]);
});

test("l'ecriture sans cle d'API est refusee", { skip: !ENABLED }, async () => {
  const response = await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ matricule, code: ueCode, note: 12, version: 1 }),
  });
  assert.equal(response.status, 401);
});

test("Q3 - etudiants bloques par une UE", { skip: !ENABLED }, async () => {
  const [ue] = await run(
    `MATCH (u:UE)<-[:PREREQUIS_DE]-(:UE) RETURN u.code AS code LIMIT 1`,
  );
  if (!ue) return;
  const response = await fetch(`${baseUrl}/api/ues/${ue.code}/etudiants-bloques?limit=5`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(Array.isArray(body.resultats));
});
