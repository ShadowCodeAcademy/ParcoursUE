/** Regles de calcul communes au generateur, a l'API et aux tests. */

export const PASS_MARK = 10;

export const round2 = (value) =>
  value === null || value === undefined ? null : Math.round((value + Number.EPSILON) * 100) / 100;

/** Moyenne ponderee par les coefficients d'evaluation. */
export function weightedAverage(evaluations) {
  if (!Array.isArray(evaluations) || evaluations.length === 0) return null;
  const totalCoef = evaluations.reduce((sum, e) => sum + (e.coef || 0), 0);
  if (totalCoef <= 0) return null;
  const total = evaluations.reduce((sum, e) => sum + (e.note ?? 0) * (e.coef || 0), 0);
  return round2(total / totalCoef);
}

export function isPassed(note, passMark = PASS_MARK) {
  return typeof note === "number" && note >= passMark;
}

/** Moyenne d'un semestre, ponderee par les credits des UE. */
export function semesterAverage(semester) {
  if (!semester || !Array.isArray(semester.ues)) return null;
  const graded = semester.ues.filter((ue) => typeof ue.note === "number");
  const credits = graded.reduce((sum, ue) => sum + (ue.credits || 0), 0);
  if (credits === 0) return null;
  const total = graded.reduce((sum, ue) => sum + ue.note * (ue.credits || 0), 0);
  return round2(total / credits);
}

/** Moyenne generale (toutes UE notees, ponderee par les credits). */
export function overallAverage(semesters) {
  if (!Array.isArray(semesters)) return null;
  const ues = semesters.flatMap((s) => (Array.isArray(s.ues) ? s.ues : []));
  return semesterAverage({ ues });
}

export function creditsValidated(semesters) {
  if (!Array.isArray(semesters)) return 0;
  return semesters
    .flatMap((s) => (Array.isArray(s.ues) ? s.ues : []))
    .filter((ue) => ue.valide === true)
    .reduce((sum, ue) => sum + (ue.credits || 0), 0);
}
