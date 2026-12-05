import config from "./config.js";
import { createApp } from "./app.js";
import { connectMongo, closeMongo } from "./db/mongo.js";
import { connectNeo4j, closeNeo4j } from "./db/neo4j.js";

/**
 * Point d'entree de l'API REST.
 * Les deux bases sont connectees avec reprise : l'API peut demarrer avant
 * que les conteneurs soient totalement prets.
 */
async function main() {
  await connectMongo();
  await connectNeo4j();

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    console.log(`[api] ParcoursUE a l'ecoute sur http://${config.host}:${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`[api] ${signal} recu, arret en cours`);
    server.close();
    await Promise.allSettled([closeMongo(), closeNeo4j()]);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error("[api] demarrage impossible :", error.message);
  process.exit(1);
});
