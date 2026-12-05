import { run } from "../db/neo4j.js";
import { findCyclesFromEdges } from "../domain/cycles.js";

/**
 * Maquette et parcours (Neo4j).
 *
 * Modele :
 *   (:Filiere)-[:PROPOSE]->(:UE)
 *   (:UE)-[:PREREQUIS_DE]->(:UE)          // a est prerequis de b
 *   (:Etudiant)-[:A_SUIVI {note, valide}]->(:UE)
 */

/** Liste filtree des UE de la maquette. */
export async function listUes({ filiere, semestre, limit = 20 } = {}) {
  const boundedLimit = Math.min(Math.max(Number(limit) || 20, 1), 300);
  return run(
    `MATCH (u:UE)
     WHERE ($filiere IS NULL OR u.filiere = $filiere)
       AND ($semestre IS NULL OR u.semestre = $semestre)
     RETURN u.code AS code, u.intitule AS intitule, u.credits AS credits,
            u.semestre AS semestre, u.filiere AS filiere
     ORDER BY code LIMIT toInteger($limit)`,
    { filiere: filiere || null, semestre: semestre || null, limit: boundedLimit },
  );
}

export async function getUe(code) {
  const rows = await run(
    `MATCH (u:UE {code: $code})
     RETURN u.code AS code, u.intitule AS intitule, u.credits AS credits,
            u.semestre AS semestre, u.filiere AS filiere`,
    { code },
  );
  return rows[0] || null;
}

/** Q2 (partie 1) : prerequis directs d'une UE. */
export async function directPrerequisites(code) {
  return run(
    `MATCH (p:UE)-[:PREREQUIS_DE]->(u:UE {code: $code})
     RETURN p.code AS code, p.intitule AS intitule, p.credits AS credits, p.semestre AS semestre
     ORDER BY code`,
    { code },
  );
}

/** Q2 (partie 2) : prerequis indirects (fermeture transitive) d'une UE. */
export async function indirectPrerequisites(code) {
  return run(
    `MATCH chemin = (x:UE)-[:PREREQUIS_DE*1..10]->(u:UE {code: $code})
     WITH x, min(length(chemin)) AS distance
     RETURN x.code AS code, x.intitule AS intitule, distance
     ORDER BY distance, code`,
    { code },
  );
}

/**
 * F3 / Q7 : etat des prerequis d'un etudiant pour une UE.
 * Renvoie null si l'UE n'existe pas.
 */
export async function prerequisiteStatus(matricule, code) {
  const ue = await getUe(code);
  if (!ue) return null;

  const rows = await run(
    `MATCH (u:UE {code: $code})
     OPTIONAL MATCH (p:UE)-[:PREREQUIS_DE]->(u)
     WITH u, p
     WHERE p IS NOT NULL
     OPTIONAL MATCH (e:Etudiant {matricule: $matricule})-[s:A_SUIVI]->(p)
     RETURN p.code AS code, p.intitule AS intitule, p.credits AS credits,
            s.note AS note, coalesce(s.valide, false) AS valide
     ORDER BY code`,
    { matricule, code },
  );

  const prerequis = rows.map((row) => ({
    code: row.code,
    intitule: row.intitule,
    credits: row.credits,
    note: row.note ?? null,
    valide: row.valide === true,
  }));

  const manquants = prerequis.filter((item) => !item.valide);
  return {
    ue,
    prerequis,
    manquants,
    autorise: manquants.length === 0,
  };
}

/** Q3 : etudiants bloques parce qu'ils ont echoue un prerequis (direct ou non). */
export async function blockedStudents(code, limit = 50) {
  const boundedLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
  const rows = await run(
    `MATCH (u:UE {code: $code})<-[:PREREQUIS_DE*1..8]-(p:UE)<-[s:A_SUIVI]-(e:Etudiant)
     WHERE s.valide = false
     WITH e, collect(DISTINCT p.code) AS manquantes, collect(DISTINCT p.intitule) AS intitules
     RETURN e.matricule AS matricule, e.nom AS nom, e.prenom AS prenom,
            e.filiere AS filiere, e.promotion AS promotion,
            manquantes, intitules, size(manquantes) AS nombre
     ORDER BY nombre DESC, nom
     LIMIT toInteger($limit)`,
    { code, limit: boundedLimit },
  );
  return { ue: code, nombre: rows.length, resultats: rows };
}

/** Q4 : parcours le plus court vers une UE cible a partir des UE deja validees. */
export async function shortestPathTo(matricule, code, limit = 5) {
  const boundedLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
  return run(
    `MATCH (e:Etudiant {matricule: $matricule})-[:A_SUIVI {valide: true}]->(depart:UE)
     MATCH chemin = shortestPath((depart)-[:PREREQUIS_DE*1..8]->(cible:UE {code: $code}))
     RETURN depart.code AS depuis, [n IN nodes(chemin) | n.code] AS parcours,
            length(chemin) AS etapes
     ORDER BY etapes, depuis LIMIT toInteger($limit)`,
    { matricule, code, limit: boundedLimit },
  );
}

/** Nombre de dependants directs et transitifs de chaque UE (goulots). */
export async function dependentsByUe() {
  return run(
    `MATCH (u:UE)
     OPTIONAL MATCH (u)<-[:PREREQUIS_DE]-(direct:UE)
     WITH u, count(DISTINCT direct) AS directs
     OPTIONAL MATCH (u)<-[:PREREQUIS_DE*1..6]-(transitif:UE)
     RETURN u.code AS code, u.semestre AS semestre, directs,
            count(DISTINCT transitif) AS dependants`,
  );
}

async function edges() {
  return run(`MATCH (a:UE)-[:PREREQUIS_DE]->(b:UE) RETURN a.code AS from, b.code AS to ORDER BY from, to`);
}

/**
 * F4 : detection de cycles de prerequis.
 * Tentative via APOC (apoc.nodes.cycles) puis repli sur un DFS local si
 * l'extension n'est pas installee.
 */
export async function findCycles(limit = 10) {
  try {
    return await run(
      `MATCH (u:UE)
       WITH collect(u) AS ues
       CALL apoc.nodes.cycles(ues, {relTypes: ['PREREQUIS_DE'], maxDepth: 12}) YIELD path
       RETURN [n IN nodes(path) | n.code] AS cycle, length(path) AS longueur
       LIMIT toInteger($limit)`,
      { limit },
    );
  } catch (error) {
    console.warn(`[graph] APOC indisponible (${error.message}) : repli DFS`);
    const cycles = findCyclesFromEdges(await edges(), limit);
    return cycles.map((item) => ({ cycle: item.cycle, longueur: item.longueur }));
  }
}

export async function graphStats() {
  const rows = await run(
    `MATCH (e:Etudiant) WITH count(e) AS etudiants
     MATCH (u:UE) WITH etudiants, count(u) AS ues
     MATCH ()-[r:PREREQUIS_DE]->() WITH etudiants, ues, count(r) AS prerequis
     MATCH ()-[v:A_SUIVI]->()
     RETURN etudiants, ues, prerequis, count(v) AS suivis`,
  );
  return rows[0] || null;
}
