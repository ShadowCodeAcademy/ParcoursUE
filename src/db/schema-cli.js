import config from "../config.js";
import { connectMongo, closeMongo } from "./mongo.js";
import { ensureSchema } from "./schema.js";
import { connectNeo4j, closeNeo4j } from "./neo4j.js";

/**
 * Point d'entree CLI : node src/db/schema.js
 * Cree les validateurs, index et contraintes sans recharger les donnees.
 */
const run = async () => {
  console.log(`[schema] base ${config.mongo.db} / graphe Neo4j`);
  await connectMongo({ retries: 10, delayMs: 1000 });
  await connectNeo4j({ retries: 10, delayMs: 1000 });
  await ensureSchema();
  await closeMongo();
  await closeNeo4j();
};

run().catch((error) => {
  console.error("[schema] echec :", error.message);
  process.exitCode = 1;
});
