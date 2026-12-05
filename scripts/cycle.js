import { connectNeo4j, closeNeo4j, run } from "../src/db/neo4j.js";
import { findCycles } from "../src/services/graph.js";

/**
 * F4 : demonstration de la detection de cycles de maquette.
 *
 *   node scripts/cycle.js --add      # injecte une dependance absurde S6 -> S1
 *   node scripts/cycle.js --check    # liste les cycles detectes
 *   node scripts/cycle.js --remove   # retire les dependances injectees
 */

const mode = process.argv.includes("--add")
  ? "add"
  : process.argv.includes("--remove")
    ? "remove"
    : "check";

async function main() {
  await connectNeo4j({ retries: 5 });

  if (mode === "add") {
    const [cible] = await run(
      `MATCH (u:UE {filiere: 'GL', semestre: 'S1'}) RETURN u.code AS code ORDER BY code LIMIT 1`,
    );
    const [source] = await run(
      `MATCH (u:UE {filiere: 'GL', semestre: 'S6'}) RETURN u.code AS code ORDER BY code LIMIT 1`,
    );
    if (!cible || !source) throw new Error("maquette absente : lancer d'abord `npm run seed`");

    await run(
      `MATCH (s:UE {code: $source}), (c:UE {code: $cible})
       MERGE (s)-[r:PREREQUIS_DE {injecte: true}]->(c)`,
      { source: source.code, cible: cible.code },
    );
    console.log(`[cycle] dependance injectee : ${source.code} -> ${cible.code} (cycle volontaire)`);
  }

  if (mode === "remove") {
    const result = await run(
      `MATCH ()-[r:PREREQUIS_DE {injecte: true}]->() DELETE r RETURN count(r) AS supprimees`,
    );
    console.log(`[cycle] ${result[0]?.supprimees ?? 0} dependance(s) injectee(s) retiree(s)`);
  }

  const cycles = await findCycles(10);
  console.log(`[cycle] cycles detectes : ${cycles.length}`);
  for (const item of cycles) {
    console.log(`  - ${item.cycle.join(" -> ")} (longueur ${item.longueur})`);
  }
  if (cycles.length === 0) console.log("  maquette valide : aucun cycle de prerequis");

  await closeNeo4j();
}

main().catch(async (error) => {
  console.error("[cycle] echec :", error.message);
  await closeNeo4j();
  process.exitCode = 1;
});
