import { students } from "../db/mongo.js";
import { dependentsByUe } from "./graph.js";

/**
 * Traitements analytiques (E6).
 *  - pipeline d'agregation MongoDB sur les notes imbriquees
 *  - jointure applicative avec les dependances issues du graphe Neo4j
 */

/** Q6 : taux de reussite et moyenne par UE (pipeline d'agregation). */
export async function successRateByUe({ limit = 300 } = {}) {
  return students()
    .aggregate([
      { $unwind: "$semestres" },
      { $unwind: "$semestres.ues" },
      {
        $group: {
          _id: "$semestres.ues.code",
          presents: { $sum: 1 },
          reussites: { $sum: { $cond: [{ $eq: ["$semestres.ues.valide", true] }, 1, 0] } },
          moyenne: { $avg: "$semestres.ues.note" },
          intitule: { $first: "$semestres.ues.intitule" },
        },
      },
      {
        $project: {
          _id: 0,
          code: "$_id",
          intitule: 1,
          presents: 1,
          reussites: 1,
          tauxReussite: { $round: [{ $divide: ["$reussites", "$presents"] }, 4] },
          moyenne: { $round: ["$moyenne", 2] },
        },
      },
      { $sort: { tauxReussite: 1, code: 1 } },
      { $limit: Math.min(Math.max(Number(limit) || 300, 1), 300) },
    ])
    .toArray();
}

/** Q9 : moyenne et effectif par promotion. */
export async function averageByPromotion() {
  return students()
    .aggregate([
      {
        $group: {
          _id: "$promotion",
          effectif: { $sum: 1 },
          moyenne: { $avg: "$moyenneGenerale" },
          moyenneMin: { $min: "$moyenneGenerale" },
          moyenneMax: { $max: "$moyenneGenerale" },
          creditsMoyens: { $avg: "$creditsValides" },
        },
      },
      {
        $project: {
          _id: 0,
          promotion: "$_id",
          effectif: 1,
          moyenne: { $round: ["$moyenne", 2] },
          moyenneMin: { $round: ["$moyenneMin", 2] },
          moyenneMax: { $round: ["$moyenneMax", 2] },
          creditsMoyens: { $round: ["$creditsMoyens", 1] },
        },
      },
      { $sort: { promotion: 1 } },
    ])
    .toArray();
}

/** Repartition par filiere (pipeline avec $facet). */
export async function distributionByFiliere() {
  const [result] = await students()
    .aggregate([
      {
        $facet: {
          parFiliere: [
            {
              $group: {
                _id: "$filiere",
                effectif: { $sum: 1 },
                moyenne: { $avg: "$moyenneGenerale" },
              },
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, filiere: "$_id", effectif: 1, moyenne: { $round: ["$moyenne", 2] } } },
          ],
          mentions: [
            {
              $bucket: {
                groupBy: "$moyenneGenerale",
                boundaries: [0, 10, 12, 14, 16, 20.01],
                default: "hors bornes",
                output: { effectif: { $sum: 1 } },
              },
            },
          ],
        },
      },
    ])
    .toArray();
  return result;
}

/**
 * Q8 : UE goulots d'etranglement.
 * Beaucoup d'echecs (MongoDB) ET beaucoup de dependants (Neo4j).
 */
export async function bottlenecks({ maxTaux = 0.65, limit = 15 } = {}) {
  const [taux, dependants] = await Promise.all([successRateByUe({ limit: 300 }), dependentsByUe()]);
  const dependantsParUe = new Map(dependants.map((row) => [row.code, row]));

  return taux
    .filter((ue) => ue.tauxReussite < maxTaux)
    .map((ue) => {
      const graphe = dependantsParUe.get(ue.code) || { dependants: 0, directs: 0, semestre: null };
      return {
        code: ue.code,
        intitule: ue.intitule,
        semestre: graphe.semestre,
        presents: ue.presents,
        tauxReussite: ue.tauxReussite,
        moyenne: ue.moyenne,
        dependantsDirects: graphe.directs,
        dependantsTransitifs: graphe.dependants,
        // Un goulot : faible reussite ponderee par le nombre d'UE qui en dependent.
        score: Math.round((1 - ue.tauxReussite) * (1 + graphe.dependants) * 1000) / 1000,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(Math.max(Number(limit) || 15, 1), 100));
}
