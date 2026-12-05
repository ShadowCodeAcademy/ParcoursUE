import { performance } from "node:perf_hooks";
import config from "../src/config.js";
import { connectMongo, closeMongo, getDb } from "../src/db/mongo.js";

/**
 * E8 : mesure de deux requetes avant / apres index.
 *
 * Pour chaque scenario : l'index est supprime, la requete est expliquee
 * trois fois (on garde la mediane), puis l'index est recree et la requete
 * est expliquee a nouveau. On rapporte docsExamined, keysExamined et le
 * temps d'execution, plus le plan gagnant.
 *
 *   node scripts/bench.js
 */

const REPEATS = 3;

const SCENARIOS = [
  {
    nom: "S1 - etudiants sous la moyenne (Q5)",
    index: { key: { moyenneGenerale: 1 }, name: "moyenne_generale" },
    requete: {
      find: "students",
      filter: { moyenneGenerale: { $lt: 10 } },
      sort: { moyenneGenerale: 1 },
      limit: 50,
    },
  },
  {
    nom: "S2 - dossiers contenant une UE donnee",
    index: { key: { "semestres.ues.code": 1 }, name: "ue_code" },
    requete: {
      find: "students",
      filter: { "semestres.ues.code": "UE-GL-401" },
      limit: 50,
    },
  },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function explain(db, requete) {
  const result = await db.command({ explain: requete, verbosity: "executionStats" });
  const stats = result.executionStats || {};
  return {
    plan: result.queryPlanner?.winningPlan?.stage ||
      result.queryPlanner?.winningPlan?.inputStage?.stage || "?",
    docsExamined: stats.totalDocsExamined ?? 0,
    keysExamined: stats.totalKeysExamined ?? 0,
    millis: stats.executionTimeMillis ?? 0,
  };
}

async function measure(db, requete) {
  const samples = [];
  for (let i = 0; i < REPEATS; i += 1) {
    samples.push(await explain(db, requete));
    await sleep(50);
  }
  samples.sort((a, b) => a.millis - b.millis);
  return samples[Math.floor(samples.length / 2)];
}

async function dropIndex(coll, name) {
  try {
    await coll.dropIndex(name);
    return true;
  } catch (error) {
    if (error.codeName === "IndexNotFound" || error.code === 27) return false;
    throw error;
  }
}

function format(etape) {
  return `${etape.plan.padEnd(12)} docs=${String(etape.docsExamined).padStart(7)}  ` +
    `keys=${String(etape.keysExamined).padStart(7)}  ${String(etape.millis).padStart(4)} ms`;
}

async function main() {
  await connectMongo({ retries: 5 });
  const db = getDb();
  const coll = db.collection("students");
  const total = await coll.countDocuments();
  console.log(`\nE8 - index : ${total} dossiers etudiants en base (${config.mongo.db})\n`);

  const started = performance.now();
  for (const scenario of SCENARIOS) {
    console.log(`--- ${scenario.nom} -------------------------------------------`);
    const dropped = await dropIndex(coll, scenario.index.name);
    if (!dropped) console.log("    (index deja absent)");

    const avant = await measure(db, scenario.requete);
    await coll.createIndex(scenario.index.key, { name: scenario.index.name });
    await sleep(200);
    const apres = await measure(db, scenario.requete);

    console.log(`  avant  ${format(avant)}`);
    console.log(`  apres  ${format(apres)}`);
    const gain = avant.docsExamined === 0 ? 0 : 1 - apres.docsExamined / avant.docsExamined;
    console.log(`  documents examines : x${(1 / Math.max(1 - gain, 0.0001)).toFixed(1)} moins nombreux`);
    console.log("");

    await dropIndex(coll, scenario.index.name);
    await coll.createIndex(scenario.index.key, { name: scenario.index.name });
  }

  console.log(`duree du banc : ${((performance.now() - started) / 1000).toFixed(1)} s`);
  console.log("Rappel : avec un index, le plan passe de COLLSCAN a IXSCAN/FETCH.\n");
  await closeMongo();
}

main().catch(async (error) => {
  console.error("[bench] echec :", error.message);
  await closeMongo();
  process.exitCode = 1;
});
