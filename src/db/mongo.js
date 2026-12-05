import { MongoClient } from "mongodb";
import config from "../config.js";

let client = null;
let database = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connexion au jeu de repliques MongoDB, avec reprise (utile au demarrage
 * des conteneurs). Le client est cree en writeConcern "majority" par defaut :
 * une ecriture n'est acquittee que par la majorite des noeuds.
 */
export async function connectMongo({ retries = 90, delayMs = 2000 } = {}) {
  if (database) return database;
  let lastError = null;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      client = new MongoClient(config.mongo.uri, {
        serverSelectionTimeoutMS: 8000,
        retryWrites: true,
        writeConcern: { w: "majority", wtimeoutMS: 10000 },
        readPreference: "primary",
        appName: "parcoursue-api",
      });
      await client.connect();
      database = client.db(config.mongo.db);
      await database.command({ ping: 1 });
      console.log(`[mongo] connecte a ${config.mongo.db}`);
      return database;
    } catch (error) {
      lastError = error;
      if (client) {
        await client.close().catch(() => {});
        client = null;
      }
      console.warn(`[mongo] tentative ${attempt}/${retries} : ${error.message}`);
      if (attempt < retries) await sleep(delayMs);
    }
  }
  throw new Error(`Connexion MongoDB impossible : ${lastError?.message}`);
}

export function getDb() {
  if (!database) throw new Error("MongoDB n'est pas connecte (appeler connectMongo)");
  return database;
}

export const students = () => getDb().collection("students");
export const auditLogs = () => getDb().collection("audit_logs");
export const epreuve = () => getDb().collection("epreuve");

export async function closeMongo() {
  if (client) await client.close();
  client = null;
  database = null;
}
