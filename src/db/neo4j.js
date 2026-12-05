import neo4j from "neo4j-driver";
import config from "../config.js";

let driver = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Connexion au graphe Neo4j (base unique "neo4j", Community Edition). */
export async function connectNeo4j({ retries = 90, delayMs = 2000 } = {}) {
  if (driver) return driver;
  let lastError = null;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      driver = neo4j.driver(
        config.neo4j.uri,
        neo4j.auth.basic(config.neo4j.user, config.neo4j.password),
        {
          disableLosslessIntegers: true,
          maxConnectionPoolSize: 50,
          connectionTimeout: 8000,
          logging: neo4j.logging.console("warn"),
        },
      );
      await driver.verifyConnectivity();
      console.log(`[neo4j] connecte a ${config.neo4j.uri}`);
      return driver;
    } catch (error) {
      lastError = error;
      if (driver) {
        await driver.close().catch(() => {});
        driver = null;
      }
      console.warn(`[neo4j] tentative ${attempt}/${retries} : ${error.message}`);
      if (attempt < retries) await sleep(delayMs);
    }
  }
  throw new Error(`Connexion Neo4j impossible : ${lastError?.message}`);
}

export function getDriver() {
  if (!driver) throw new Error("Neo4j n'est pas connecte (appeler connectNeo4j)");
  return driver;
}

/**
 * Execute une requete Cypher et renvoie des objets JS simples
 * (les entiers Neo4j sont convertis grace a disableLosslessIntegers).
 */
export async function run(cypher, params = {}, { database = "neo4j" } = {}) {
  const session = getDriver().session({ database });
  try {
    const result = await session.run(cypher, params);
    return result.records.map((record) => record.toObject());
  } finally {
    await session.close();
  }
}

export async function closeNeo4j() {
  if (driver) await driver.close();
  driver = null;
}
