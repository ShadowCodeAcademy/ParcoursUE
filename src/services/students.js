import { students, auditLogs } from "../db/mongo.js";
import { overallAverage, semesterAverage, creditsValidated } from "../domain/notes.js";

/**
 * Dossiers etudiants (MongoDB).
 * Q1 : releve d'un etudiant
 * Q5 : etudiants dont la moyenne est inferieure a 10
 */

const PROJECTION_LISTE = {
  _id: 0,
  matricule: 1,
  nom: 1,
  prenom: 1,
  filiere: 1,
  promotion: 1,
  moyenneGenerale: 1,
  creditsValides: 1,
};

export async function getReleve(matricule) {
  const document = await students().findOne({ matricule }, { projection: { _id: 0 } });
  if (!document) return null;

  return {
    ...document,
    moyenneGenerale: overallAverage(document.semestres),
    creditsValides: creditsValidated(document.semestres),
    moyennesSemestres: (document.semestres || []).map((semestre) => ({
      code: semestre.code,
      annee: semestre.annee,
      moyenne: semesterAverage(semestre),
      credits: (semestre.ues || [])
        .filter((ue) => ue.valide)
        .reduce((sum, ue) => sum + (ue.credits || 0), 0),
    })),
  };
}

export async function listStudents({ filiere, promotion, q, limit = 20, skip = 0 } = {}) {
  const filter = {};
  if (filiere) filter.filiere = filiere;
  if (promotion) filter.promotion = String(promotion);
  if (q) filter.$or = [{ nom: new RegExp(q, "i") }, { prenom: new RegExp(q, "i") }, { matricule: new RegExp(q, "i") }];

  const boundedLimit = Math.min(Math.max(Number(limit) || 20, 1), 200);
  const documents = await students()
    .find(filter, { projection: PROJECTION_LISTE })
    .sort({ nom: 1, prenom: 1 })
    .skip(Math.max(Number(skip) || 0, 0))
    .limit(boundedLimit)
    .toArray();

  const total = await students().countDocuments(filter);
  return { total, limit: boundedLimit, skip: Number(skip) || 0, resultats: documents };
}

export async function listStudentsBelowAverage(max = 10, limit = 50) {
  const boundedMax = Number(max) || 10;
  const boundedLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
  const documents = await students()
    .find({ moyenneGenerale: { $lt: boundedMax } }, { projection: PROJECTION_LISTE })
    .sort({ moyenneGenerale: 1, matricule: 1 })
    .limit(boundedLimit)
    .toArray();
  return {
    seuil: boundedMax,
    nombre: await students().countDocuments({ moyenneGenerale: { $lt: boundedMax } }),
    resultats: documents,
  };
}

/** Met a jour les champs derives (moyenne, credits) apres une saisie de note. */
export async function refreshDerivedFields(matricule) {
  const document = await students().findOne(
    { matricule },
    { projection: { semestres: 1 } },
  );
  if (!document) return null;

  const moyenneGenerale = overallAverage(document.semestres);
  const creditsValides = creditsValidated(document.semestres);
  await students().updateOne({ matricule }, { $set: { moyenneGenerale, creditsValides } });
  return { moyenneGenerale, creditsValides };
}

export async function logAudit(entry) {
  await auditLogs().insertOne({ at: new Date(), ...entry });
}
