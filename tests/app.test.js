import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test("GET /health repond sans base de donnees", async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
});

test("GET / documente les endpoints", async () => {
  const body = await fetch(`${baseUrl}/`).then((r) => r.json());
  assert.equal(body.service, "ParcoursUE - IFT533 P09");
  assert.ok(body.endpoints.length >= 10);
  assert.ok(body.endpoints.some((e) => e.path === "/api/ue/:code/prerequis" || e.path === "/api/ues/:code/prerequis"));
});

test("une route inconnue renvoie 404", async () => {
  const response = await fetch(`${baseUrl}/api/inexistant`);
  assert.equal(response.status, 404);
});

test("une ecriture sans cle d'API renvoie 401", async () => {
  const response = await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ matricule: "ETU210001", code: "UE-GL-401", note: 12, version: 1 }),
  });
  assert.equal(response.status, 401);
});

test("une note hors bornes est refusee (400) avant toute ecriture", async () => {
  const response = await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.API_KEY || "dev-api-key" },
    body: JSON.stringify({ matricule: "ETU210001", code: "UE-GL-401", note: 25, version: 1 }),
  });
  assert.equal(response.status, 400);
});
