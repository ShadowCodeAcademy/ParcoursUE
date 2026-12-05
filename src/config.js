import fs from "node:fs";
import path from "node:path";

/**
 * Chargement minimaliste d'un fichier .env (aucune dependance externe).
 * Les variables deja presentes dans l'environnement ont la priorite.
 */
function loadDotEnv(file = path.resolve(process.cwd(), ".env")) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

const str = (key, fallback) => {
  const value = process.env[key];
  return value !== undefined && String(value).length > 0 ? String(value) : fallback;
};
const num = (key, fallback) => {
  const value = Number(process.env[key]);
  return Number.isFinite(value) ? value : fallback;
};

const mongoUser = str("MONGO_ROOT_USER", "parcoursue");
const mongoPassword = str("MONGO_ROOT_PASSWORD", "changeme-dev-only");
const mongoHosts = str("MONGO_HOSTS", "localhost:27017,localhost:27018,localhost:27019");

const environment = str("NODE_ENV", "development");

export const config = {
  env: environment,
  // En conteneur, l'API doit ecouter sur toutes les interfaces ; en local,
  // on reste sur la boucle locale (pas de regle de pare-feu inutile).
  host: str("API_HOST", environment === "production" ? "0.0.0.0" : "127.0.0.1"),
  port: num("API_PORT", 3000),
  apiKey: str("API_KEY", "dev-api-key"),
  corsOrigin: str("CORS_ORIGIN", "*"),
  mongo: {
    uri: str(
      "MONGO_URI",
      `mongodb://${encodeURIComponent(mongoUser)}:${encodeURIComponent(mongoPassword)}@${mongoHosts}/?replicaSet=rs0&authSource=admin`,
    ),
    db: str("MONGO_DB", "parcoursue"),
    user: mongoUser,
    password: mongoPassword,
  },
  neo4j: {
    uri: str("NEO4J_URI", "bolt://localhost:7687"),
    user: str("NEO4J_USER", "neo4j"),
    password: str("NEO4J_PASSWORD", "changeme-dev-only"),
  },
  seed: {
    value: num("SEED", 20260709),
    students: num("SEED_STUDENTS", 5000),
    filieres: 6,
    ues: 300,
    notes: 200000,
  },
};

export default config;
