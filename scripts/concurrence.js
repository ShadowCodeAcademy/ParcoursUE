import { MongoClient } from "mongodb";
import config from "../src/config.js";
import { connectMongo, closeMongo, students } from "../src/db/mongo.js";

/**
 * E5 : mises a jour concurrentes d'une meme note.
 *
 * 1. Sans controle : deux enseignants lisent la meme version puis ecrivent.
 *    Les deux ecritures reussissent -> mise a jour perdue (lost update).
 * 2. Avec verrouillage optimiste : la seconde ecriture ne correspond plus au
 *    filtre { version } et est rejetee (HTTP 409 cote API).
 * 3. Verification via l'API HTTP si elle est joignable (API_URL).
 */

const API_URL = process.env.API_URL || "http://localhost:3000";
const API_KEY = process.env.API_KEY || config.apiKey;

async function pickTarget() {
  const document = await students().findOne(
    { "semestres.ues": { $exists: true } },
    { projection: { matricule: 1, version: 1, semestres: 1 } },
  );
  const semestre = document.semestres[0];
  const ue = semestre.ues[0];
  return { matricule: document.matricule, version: document.version, semestre: semestre.code, code: ue.code, note: ue.note };
}

async function setNote(coll, matricule, semestreCode, code, note, { version } = {}) {
  const filter = { matricule, "semestres.ues.code": code };
  if (version !== undefined) filter.version = version;

  return coll.updateOne(
    filter,
    {
      $set: { "semestres.$[s].ues.$[u].note": note, "semestres.$[s].ues.$[u].valide": note >= 10 },
      $inc: { version: 1 },
    },
    { arrayFilters: [{ "s.code": semestreCode }, { "u.code": code }] },
  );
}

async function viaApi(matricule, code, note, version) {
  const response = await fetch(`${API_URL}/api/notes`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": API_KEY, "x-enseignant": "ENS-DEMO" },
    body: JSON.stringify({ matricule, code, note, version }),
  });
  return { status: response.status, body: await response.json() };
}

async function main() {
  await connectMongo({ retries: 3 });
  const coll = students();
  const target = await pickTarget();
  console.log(`\nE5 - concurrence sur ${target.matricule} / ${target.code} (note initiale ${target.note}, version ${target.version})\n`);

  // 1. Mise a jour perdue ---------------------------------------------------
  const lectureA = await coll.findOne({ matricule: target.matricule }, { projection: { version: 1 } });
  const lectureB = await coll.findOne({ matricule: target.matricule }, { projection: { version: 1 } });

  const a = await setNote(coll, target.matricule, target.semestre, target.code, 12);
  const b = await setNote(coll, target.matricule, target.semestre, target.code, 16);
  const apresSansControle = await coll.findOne(
    { matricule: target.matricule, "semestres.ues.code": target.code },
    { projection: { semestres: 1, version: 1 } },
  );
  const noteFinale = apresSansControle.semestres
    .flatMap((s) => s.ues)
    .find((ue) => ue.code === target.code).note;

  console.log("1) SANS VERROUILLAGE (lecture puis ecriture)");
  console.log(`   versions lues : A=${lectureA.version}, B=${lectureB.version}`);
  console.log(`   A ecrit 12    : matched=${a.matchedCount}, modified=${a.modifiedCount}`);
  console.log(`   B ecrit 16    : matched=${b.matchedCount}, modified=${b.modifiedCount}`);
  console.log(`   note finale   : ${noteFinale}  -> la saisie de A est perdue\n`);

  // 2. Verrouillage optimiste ----------------------------------------------
  const lectureOptimiste = await coll.findOne(
    { matricule: target.matricule },
    { projection: { version: 1 } },
  );
  const versionCommune = lectureOptimiste.version;

  const c = await setNote(coll, target.matricule, target.semestre, target.code, 13, { version: versionCommune });
  const d = await setNote(coll, target.matricule, target.semestre, target.code, 17, { version: versionCommune });

  console.log("2) AVEC VERROUILLAGE OPTIMISTE (filtre sur version)");
  console.log(`   version lue   : ${versionCommune}`);
  console.log(`   A ecrit 13    : matched=${c.matchedCount}  ${c.matchedCount === 1 ? "accepte" : "rejete (409)"}`);
  console.log(`   B ecrit 17    : matched=${d.matchedCount}  ${d.matchedCount === 1 ? "accepte" : "rejete (409)"}`);
  console.log("   -> une seule ecriture passe, l'autre est rejetee proprement\n");

  // 3. Verification via l'API ----------------------------------------------
  try {
    const etat = await fetch(`${API_URL}/api/notes/${target.matricule}/${target.code}`).then((r) => r.json());
    const [r1, r2] = await Promise.all([
      viaApi(target.matricule, target.code, 14, etat.version),
      viaApi(target.matricule, target.code, 18, etat.version),
    ]);
    console.log("3) VIA L'API REST (deux requetes simultanees, meme version)");
    console.log(`   reponse A : ${r1.status} ${r2.status === 200 || r2.status === 409 ? "" : ""}${r1.body.error || `note ${r1.body.note}`}`);
    console.log(`   reponse B : ${r2.status} ${r2.body.error || `note ${r2.body.note}`}`);
    console.log("   -> 200 pour la premiere, 409 pour la seconde (verrouillage optimiste)\n");
  } catch (error) {
    console.log(`3) API injoignable (${API_URL}) : ${error.message}\n`);
  }

  // Restauration de la note initiale ---------------------------------------
  const courant = await coll.findOne(
    { matricule: target.matricule },
    { projection: { version: 1 } },
  );
  await setNote(coll, target.matricule, target.semestre, target.code, target.note, { version: courant.version });
  console.log(`note restauree a ${target.note} (version ${courant.version + 1})\n`);

  await closeMongo();
}

main().catch(async (error) => {
  console.error("[concurrence] echec :", error.message);
  await closeMongo();
  process.exitCode = 1;
});
