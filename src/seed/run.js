import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import config from "../config.js";
import { buildDataset } from "../domain/dataset.js";
import { connectMongo, closeMongo, students, auditLogs, getDb } from "../db/mongo.js";
import { connectNeo4j, closeNeo4j, run } from "../db/neo4j.js";
import { ensureSchema } from "../db/schema.js";

/**
 * Generateur de donnees reproductible (E7).
 *
 *   node src/seed/run.js
 *   node src/seed/run.js --students=800 --graph=passed
 *   node src/seed/run.js --seed=42 --export
 *
 * La graine (--seed) fixe l'integralite du jeu de donnees : deux executions
 * avec la meme graine produisent des documents identiques.
 */

function parseArgs(argv) {
  const options = {
    seed: config.seed.value,
    students: config.seed.students,
    graph: "full", // full | passed | none
    export: false,
    batch: 1000,
  };
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const [rawKey, rawValue = ""] = arg.slice(2).split("=");
    if (rawKey === "students") options.students = Number(rawValue);
    else if (rawKey === "seed") options.seed = Number(rawValue);
    else if (rawKey === "graph") options.graph = rawValue;
    else if (rawKey === "batch") options.batch = Number(rawValue);
    else if (rawKey === "export") options.export = true;
  }
  if (!["full", "passed", "none"].includes(options.graph)) {
    throw new Error("--graph attend full, passed ou none");
  }
  return options;
}

const log = (message) => console.log(`[seed] ${message}`);

function exportNdjson(dataset, options) {
  const dir = path.resolve(process.cwd(), "data/generated");
  fs.mkdirSync(dir, { recursive: true });

  const files = {
    "ues.ndjson": dataset.ues,
    "students.ndjson": dataset.students,
    "prerequis.ndjson": dataset.ues.flatMap((ue) => ue.prerequis.map((code) => ({ ue: ue.code, prerequis: code }))),
  };

  for (const [name, rows] of Object.entries(files)) {
    const target = path.join(dir, name);
    const stream = fs.createWriteStream(target);
    for (const row of rows) stream.write(`${JSON.stringify(row)}\n`);
    stream.end();
    log(`export ${name} (${rows.length} lignes, graine ${options.seed})`);
  }
}

async function loadMongo(dataset, options) {
  const collection = students();
  await collection.deleteMany({});
  await auditLogs().deleteMany({});

  let inserted = 0;
  for (let i = 0; i < dataset.students.length; i += options.batch) {
    const batch = dataset.students.slice(i, i + options.batch);
    await collection.insertMany(batch, { ordered: false });
    inserted += batch.length;
    if (inserted % 1000 === 0 || inserted === dataset.students.length) {
      log(`MongoDB : ${inserted}/${dataset.students.length} dossiers etudiants`);
    }
  }
  return inserted;
}

async function loadNeo4j(dataset, options) {
  log("Neo4j : reinitialisation du graphe");
  await run("MATCH (n) DETACH DELETE n");

  await run(
    `UNWIND $rows AS row
     MERGE (f:Filiere {code: row.code})
     SET f.nom = row.nom`,
    { rows: dataset.filieres },
  );

  await run(
    `UNWIND $rows AS row
     MERGE (u:UE {code: row.code})
     SET u.intitule = row.intitule, u.credits = row.credits,
         u.semestre = row.semestre, u.filiere = row.filiere`,
    {
      rows: dataset.ues.map((ue) => ({
        code: ue.code,
        intitule: ue.intitule,
        credits: ue.credits,
        semestre: ue.semestre,
        filiere: ue.filiere,
      })),
    },
  );

  await run(
    `MATCH (f:Filiere), (u:UE)
     WHERE u.filiere = f.code
     MERGE (f)-[:PROPOSE]->(u)`,
  );

  const prerequis = dataset.ues.flatMap((ue) =>
    ue.prerequis.map((code) => ({ from: code, to: ue.code })),
  );
  await run(
    `UNWIND $rows AS row
     MATCH (p:UE {code: row.from}), (u:UE {code: row.to})
     MERGE (p)-[:PREREQUIS_DE]->(u)`,
    { rows: prerequis },
  );
  log(`Neo4j : ${dataset.ues.length} UE, ${prerequis.length} relations PREREQUIS_DE`);

  const studentRows = dataset.students.map((student) => ({
    matricule: student.matricule,
    nom: student.nom,
    prenom: student.prenom,
    filiere: student.filiere,
    promotion: student.promotion,
    moyenne: student.moyenneGenerale,
  }));

  for (let i = 0; i < studentRows.length; i += options.batch) {
    await run(
      `UNWIND $rows AS row
       MERGE (e:Etudiant {matricule: row.matricule})
       SET e.nom = row.nom, e.prenom = row.prenom, e.filiere = row.filiere,
           e.promotion = row.promotion, e.moyenne = row.moyenne`,
      { rows: studentRows.slice(i, i + options.batch) },
    );
  }
  log(`Neo4j : ${studentRows.length} etudiants`);

  if (options.graph === "none") return 0;

  const suivis = [];
  for (const student of dataset.students) {
    for (const semestre of student.semestres) {
      for (const ue of semestre.ues) {
        if (options.graph === "passed" && !ue.valide) continue;
        suivis.push({ matricule: student.matricule, code: ue.code, note: ue.note, valide: ue.valide });
      }
    }
  }

  const batchSize = 5000;
  for (let i = 0; i < suivis.length; i += batchSize) {
    await run(
      `UNWIND $rows AS row
       MATCH (e:Etudiant {matricule: row.matricule}), (u:UE {code: row.code})
       CREATE (e)-[s:A_SUIVI]->(u)
       SET s.note = row.note, s.valide = row.valide`,
      { rows: suivis.slice(i, i + batchSize) },
    );
    if ((i + batchSize) % 50000 === 0 || i + batchSize >= suivis.length) {
      log(`Neo4j : ${Math.min(i + batchSize, suivis.length)}/${suivis.length} relations A_SUIVI`);
    }
  }
  return suivis.length;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const started = performance.now();

  log(`graine ${options.seed} - ${options.students} etudiants - graphe ${options.graph}`);
  const dataset = buildDataset({ seed: options.seed, students: options.students });
  log(
    `jeu genere : ${dataset.stats.etudiants} etudiants, ${dataset.stats.ues} UE, ` +
      `${dataset.stats.notes} notes, ${dataset.stats.prerequis} prerequis`,
  );

  if (options.export) exportNdjson(dataset, options);

  await connectMongo();
  await connectNeo4j();
  await ensureSchema();

  const inserted = await loadMongo(dataset, options);
  const relations = await loadNeo4j(dataset, options);

  const [count] = await getDb().collection("students").aggregate([{ $count: "total" }]).toArray();
  const duration = ((performance.now() - started) / 1000).toFixed(1);

  log("---------------------------------------------");
  log(`dossiers MongoDB          : ${inserted} (${count?.total ?? 0} en base)`);
  log(`notes                     : ${dataset.stats.notes}`);
  log(`relations A_SUIVI Neo4j   : ${relations}`);
  log(`duree totale              : ${duration} s`);
  log("---------------------------------------------");

  await closeMongo();
  await closeNeo4j();
}

main().catch(async (error) => {
  console.error("[seed] echec :", error);
  await Promise.allSettled([closeMongo(), closeNeo4j()]);
  process.exitCode = 1;
});
