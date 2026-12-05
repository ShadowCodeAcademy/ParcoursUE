import { MongoClient } from "mongodb";
import config from "../src/config.js";

/**
 * E4 : experience de panne du primaire MongoDB.
 *
 * Le script ecrit en continu dans la collection `epreuve` et mesure : ecritures
 * acquittees, ecritures en erreur, duree d'indisponibilite percue (premiere
 * erreur -> reprise), documents reellement presents apres la reprise, primaire
 * avant et apres l'election.
 *
 * Deux variantes :
 *   - reessai (defaut) : le pilote rejoue l'ecriture sur le nouveau primaire
 *     (retryWrites actif) ; la fenetre de perte est masquee.
 *   - perte : `--retryWrites=false`, puis comptage du tag sur le nouveau
 *     primaire (`--verify=<tag> --expected=<n>`), qui rend visible une ecriture
 *     acquittee par le primaire seul et jamais repliquee.
 *
 * Utilisation (depuis l'hote, script execute dans le conteneur api) :
 *   docker compose exec api node scripts/panne.js --w=1 --duration=90
 *   docker compose exec api node scripts/panne.js --w=majority --duration=90
 *   docker compose exec api node scripts/panne.js --w=1 --retryWrites=false --duration=70
 *   docker compose exec api node scripts/panne.js --verify=perte-w1 --expected=569
 *
 * Le script affiche le primaire courant et la commande exacte a lancer dans un
 * second terminal pour provoquer la panne.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const maintenant = () => Date.now();
const court = (error) => String(error.message || error).slice(0, 120);

function parseArgs(argv) {
  const options = {
    w: "majority",
    duration: 120,
    interval: 50,
    tag: `panne-${Date.now()}`,
    retryWrites: true,
    verify: null,
    expected: null,
    wait: 60000,
  };
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const [cle, valeur = ""] = arg.slice(2).split("=");
    if (cle === "w") options.w = valeur === "1" ? 1 : valeur;
    else if (cle === "duration") options.duration = Number(valeur);
    else if (cle === "interval") options.interval = Number(valeur);
    else if (cle === "tag") options.tag = valeur;
    else if (cle === "retryWrites") options.retryWrites = valeur !== "false";
    else if (cle === "verify") options.verify = valeur;
    else if (cle === "expected") options.expected = Number(valeur);
    else if (cle === "wait") options.wait = Number(valeur);
  }
  return options;
}

/**
 * Connexion au jeu de repliques. La selection de serveur attend elle-meme un
 * primaire : c'est ce qui permet au mode verification de fonctionner pendant
 * une election, a condition de lui laisser le temps (`selectionMs`).
 */
function connexion(options, selectionMs = 4000) {
  return new MongoClient(config.mongo.uri, {
    serverSelectionTimeoutMS: selectionMs,
    retryWrites: options.retryWrites,
    appName: "parcoursue-panne",
  });
}

async function nomPrimaire(client) {
  try {
    const { primary } = await client.db("admin").command({ hello: 1 });
    return primary || "inconnu";
  } catch {
    return null;
  }
}

/**
 * Mode verification : relit le tag sur le primaire courant et compare au nombre
 * d'ecritures acquittees. Le comptage doit se faire sur le primaire elu, pas sur
 * le noeud disparu.
 */
async function verifier(options) {
  const client = connexion(options, options.wait);
  try {
    await client.connect();
    const documents = await client
      .db(config.mongo.db)
      .collection("epreuve")
      .countDocuments({ tag: options.verify });

    console.log(`\nVerification du tag ${options.verify}`);
    console.log(`primaire courant        : ${(await nomPrimaire(client)) || "inconnu"}`);
    console.log(`documents en base       : ${documents}`);
    if (!Number.isFinite(options.expected)) {
      console.log("-------------------------------------------\n");
      return;
    }
    const perdues = Math.max(options.expected - documents, 0);
    console.log(`ecritures acquittees    : ${options.expected}`);
    console.log(`ecritures perdues       : ${perdues}`);
    console.log(
      perdues > 0
        ? "Perte reelle : ces ecritures ont ete acquittees par le primaire disparu alors\n" +
            "qu'il etait le seul a les connaitre (w:1, aucune replique, pas de reessai).\n"
        : "Aucune perte : les ecritures acquittees avaient deja ete repliquees.\n",
    );
  } catch (error) {
    console.error(`[verify] echec : ${court(error)}`);
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
}

async function mesurer(options) {
  const writeConcern = { w: options.w, wtimeoutMS: 3000 };
  const etat = {
    acquittees: 0,
    erreurs: 0,
    premiereErreur: null,
    reprise: null,
    latence: 0,
    primaires: new Set(),
    documents: null,
  };

  const client = connexion(options);
  let collection = null;
  try {
    await client.connect();
    collection = client.db(config.mongo.db).collection("epreuve");
    await collection.createIndex({ tag: 1 }, { name: "epreuve_tag" }).catch(() => {});

    const avant = await nomPrimaire(client);
    if (avant) etat.primaires.add(avant);

    console.log(`\nE4 - panne du primaire (writeConcern w=${JSON.stringify(options.w)}, retryWrites=${options.retryWrites})`);
    console.log(`collection      : ${config.mongo.db}.epreuve (tag ${options.tag})`);
    console.log(`primaire avant  : ${avant || "inconnu"}`);
    console.log(`duree du test   : ${options.duration} s\n`);
    if (avant) {
      const conteneur = avant.split(":")[0];
      console.log("Pour provoquer la panne, dans un second terminal :");
      console.log(`  docker compose stop ${conteneur}`);
      console.log(`  docker compose start ${conteneur}   # a la fin du test\n`);
    }
    if (!options.retryWrites) {
      console.log("Variante perte : les ecritures ne sont pas rejouees apres la bascule.");
      console.log(`Verification apres panne : node scripts/panne.js --verify=${options.tag} --expected=<acquittees>\n`);
    }

    const fin = maintenant() + options.duration * 1000;
    while (maintenant() < fin) {
      const debut = maintenant();
      try {
        await collection.insertOne(
          { tag: options.tag, seq: etat.acquittees + etat.erreurs + 1, at: new Date() },
          { writeConcern },
        );
        etat.acquittees += 1;
        etat.latence += maintenant() - debut;
        if (etat.premiereErreur && !etat.reprise) {
          etat.reprise = maintenant();
          console.log(`[${new Date().toISOString()}] ecriture acceptee a nouveau`);
        }
        if (etat.acquittees % 20 === 0) {
          const primaire = await nomPrimaire(client);
          if (primaire) etat.primaires.add(primaire);
        }
      } catch (error) {
        etat.erreurs += 1;
        if (!etat.premiereErreur) {
          etat.premiereErreur = maintenant();
          console.log(`[${new Date().toISOString()}] premiere erreur : ${court(error)}`);
        }
      }
      await sleep(options.interval);
    }
  } catch (error) {
    console.log(`[${new Date().toISOString()}] mesure interrompue : ${court(error)}`);
  } finally {
    try {
      if (collection) etat.documents = await collection.countDocuments({ tag: options.tag });
    } catch (error) {
      console.log(`[${new Date().toISOString()}] comptage impossible sur ce noeud : ${court(error)}`);
    }
    bilan(options, etat);
    await client.close().catch(() => {});
  }
}

function bilan(options, etat) {
  const perdues = etat.documents === null ? null : Math.max(etat.acquittees - etat.documents, 0);
  const indisponibilite = etat.premiereErreur ? (etat.reprise || maintenant()) - etat.premiereErreur : 0;
  const latence = etat.acquittees > 0 ? (etat.latence / etat.acquittees).toFixed(1) : "n/a";

  console.log("\n---------------- RESULTATS ----------------");
  console.log(`writeConcern            : w=${JSON.stringify(options.w)}`);
  if (!options.retryWrites) {
    console.log(`retryWrites             : false`);
    console.log(`tag                     : ${options.tag}`);
  }
  console.log(`ecritures acquittees    : ${etat.acquittees}`);
  console.log(`ecritures en erreur     : ${etat.erreurs}`);
  console.log(`documents en base       : ${etat.documents === null ? "primaire indisponible" : etat.documents}`);
  console.log(`ecritures perdues       : ${perdues === null ? "a verifier apres bascule" : perdues}`);
  console.log(`indisponibilite percue  : ${indisponibilite} ms`);
  console.log(`latence moyenne ecrite  : ${latence} ms`);
  console.log(`primaires observes      : ${[...etat.primaires].join(" -> ")}`);
  console.log("-------------------------------------------");
  if (perdues === null) {
    console.log("Comptage a refaire sur le nouveau primaire :");
    console.log(`  node scripts/panne.js --verify=${options.tag} --expected=${etat.acquittees}\n`);
  }
  console.log(
    options.w === 1
      ? "Lecture CAP/PACELC : w=1 privilegie la disponibilite (AP) au prix de la durabilite ; un basculement peut perdre les ecritures non repliquees.\n"
      : "Lecture CAP/PACELC : w=majority conserve la coherence (CP) : les ecritures acceptees survivent au basculement, au prix d'une latence et d'un refus pendant l'election.\n",
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.verify) await verifier(options);
  else await mesurer(options);
}

main().catch((error) => {
  console.error("[panne] echec :", error.message);
  process.exitCode = 1;
});
