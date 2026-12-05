import { students } from "../db/mongo.js";
import { PASS_MARK } from "../domain/notes.js";
import { refreshDerivedFields, logAudit } from "./students.js";

/**
 * Saisie de note avec verrouillage optimiste (E5).
 *
 * Le document etudiant porte un champ `version`. Une saisie n'est acceptee
 * que si la version lue par l'enseignant correspond encore a celle du
 * document ; l'ecriture incremente la version. La seconde ecriture
 * concurrente ne correspond plus au filtre et se voit refusee (HTTP 409).
 */

export function validateGradePayload(body) {
  const errors = [];
  const note = Number(body?.note);
  const version = Number(body?.version);

  if (!body?.matricule || typeof body.matricule !== "string") errors.push("matricule requis");
  if (!body?.code || typeof body.code !== "string") errors.push("code d'UE requis");
  if (!Number.isFinite(note) || note < 0 || note > 20) errors.push("note numerique entre 0 et 20 requise");
  if (!Number.isInteger(version) || version < 1) errors.push("version entiere >= 1 requise");

  return { errors, note, version };
}

export async function readGrade(matricule, code) {
  const document = await students().findOne(
    { matricule },
    { projection: { version: 1, semestres: 1 } },
  );
  if (!document) return { status: 404, body: { error: `Etudiant ${matricule} inconnu` } };

  const semestre = (document.semestres || []).find((s) => (s.ues || []).some((ue) => ue.code === code));
  const ue = semestre?.ues.find((item) => item.code === code);
  if (!ue) return { status: 404, body: { error: `UE ${code} absente du dossier de ${matricule}` } };

  return {
    status: 200,
    body: { matricule, code, note: ue.note, valide: ue.valide, version: document.version },
  };
}

export async function recordGrade({ matricule, code, note, version, auteur = "api" }) {
  const result = await students().updateOne(
    { matricule, version, "semestres.ues.code": code },
    {
      $set: {
        "semestres.$[semestre].ues.$[ue].note": note,
        "semestres.$[semestre].ues.$[ue].valide": note >= PASS_MARK,
        "semestres.$[semestre].ues.$[ue].saisiPar": auteur,
        "semestres.$[semestre].ues.$[ue].saisieLe": new Date().toISOString(),
      },
      $inc: { version: 1 },
    },
    { arrayFilters: [{ "semestre.ues.code": code }, { "ue.code": code }] },
  );

  if (result.matchedCount === 0) {
    const current = await readGrade(matricule, code);
    if (current.status === 404) return current;

    await logAudit({
      action: "note.refusee",
      matricule,
      code,
      auteur,
      versionAttendue: version,
      versionCourante: current.body.version,
      noteCourante: current.body.note,
    });

    return {
      status: 409,
      body: {
        error: "Conflit de version : la note a ete modifiee entre la lecture et l'ecriture (verrouillage optimiste)",
        matricule,
        code,
        versionAttendue: version,
        versionCourante: current.body.version,
        noteCourante: current.body.note,
        action: "relire la note puis renvoyer la saisie avec la nouvelle version",
      },
    };
  }

  const derived = await refreshDerivedFields(matricule);
  await logAudit({
    action: "note.saisie",
    matricule,
    code,
    auteur,
    ancienneVersion: version,
    nouvelleVersion: version + 1,
    note,
  });

  return {
    status: 200,
    body: {
      matricule,
      code,
      note,
      valide: note >= PASS_MARK,
      ancienneVersion: version,
      nouvelleVersion: version + 1,
      ...derived,
    },
  };
}
