import express from "express";
import { fileURLToPath } from "node:url";
import studentsRouter from "./routes/students.js";
import uesRouter from "./routes/ues.js";
import enrollmentRouter from "./routes/enrollment.js";
import gradesRouter from "./routes/grades.js";
import { analyticsRouter, maquetteRouter } from "./routes/analytics.js";
import { getDb } from "./db/mongo.js";
import config from "./config.js";
import { run } from "./db/neo4j.js";
import { notFound, errorHandler } from "./middleware/errors.js";
import { createCorsMiddleware } from "./middleware/cors.js";

const ENDPOINTS = [
  ["GET", "/health", "sante de l'API (conteneur)"],
  ["GET", "/api/health", "sante de l'API + MongoDB + Neo4j"],
  ["GET", "/api/students?moyenneMax=10", "Q5 - etudiants sous la moyenne (ou ?filiere=&promotion=&q=)"],
  ["GET", "/api/students/:matricule/releve", "Q1 - releve de notes d'un etudiant"],
  ["GET", "/api/students/:matricule/parcours/:code", "Q4 - parcours le plus court vers une UE"],
  ["GET", "/api/ues/:code", "fiche d'une UE (maquette)"],
  ["GET", "/api/ues/:code/prerequis", "Q2 - prerequis directs et indirects"],
  ["GET", "/api/ues/:code/etudiants-bloques", "Q3 - etudiants bloques par une UE"],
  ["POST", "/api/inscriptions/verifier", "Q7 - controle d'inscription {matricule, code}"],
  ["GET", "/api/notes/:matricule/:code", "note et version courante"],
  ["POST", "/api/notes", "E5 - saisie de note (x-api-key) {matricule, code, note, version}"],
  ["GET", "/api/analytics/reussite-ue", "Q6 - taux de reussite par UE"],
  ["GET", "/api/analytics/goulots", "Q8 - UE goulots d'etranglement"],
  ["GET", "/api/analytics/moyennes-promotions", "Q9 - moyenne par promotion"],
  ["GET", "/api/analytics/filieres", "repartition par filiere et mentions"],
  ["GET", "/api/maquette/cycles", "Q10 - detection de cycles de prerequis"],
  ["GET", "/api/maquette/stats", "volumetrie du graphe"],
  ["GET", "/ui", "interface web : vue d'ensemble, releve, prerequis, reussite"],
];

// Page statique servie par l'API (aucun build, aucune dependance).
const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("json spaces", 2);
  app.use(express.json({ limit: "256kb" }));
  app.use(createCorsMiddleware(config.corsOrigin));

  app.get("/health", (_req, res) => res.json({ status: "ok", uptime: process.uptime() }));

  app.get("/", (_req, res) => {
    res.json({
      service: "ParcoursUE - IFT533 P09",
      bases: ["MongoDB (replica set rs0)", "Neo4j (maquette et prerequis)"],
      endpoints: ENDPOINTS.map(([method, path, description]) => ({ method, path, description })),
    });
  });

  app.get("/api/health", async (_req, res) => {
    const checks = { mongo: false, neo4j: false };
    try {
      await getDb().command({ ping: 1 });
      checks.mongo = true;
    } catch {
      checks.mongo = false;
    }
    try {
      await run("RETURN 1 AS ok");
      checks.neo4j = true;
    } catch {
      checks.neo4j = false;
    }
    res.status(checks.mongo && checks.neo4j ? 200 : 503).json({ status: checks.mongo && checks.neo4j ? "ok" : "degraded", checks });
  });

  app.use("/api/students", studentsRouter);
  app.use("/api/ues", uesRouter);
  app.use("/api/inscriptions", enrollmentRouter);
  app.use("/api/notes", gradesRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/maquette", maquetteRouter);
  // Page statique (le front lit l'API via fetch). index.html est servi sur /ui et /ui/.
  app.use("/ui", express.static(PUBLIC_DIR, { index: "index.html" }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
