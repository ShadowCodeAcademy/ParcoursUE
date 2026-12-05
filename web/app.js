/**
 * Interface web de ParcoursUE.
 * Page statique servie par l'API (/ui) : elle consomme les routes REST
 * existantes, sans cle d'API (toutes les routes utilisees sont en lecture).
 * Aucun build, aucune dependance : DOM natif et fetch.
 */

const $ = (selecteur) => document.querySelector(selecteur);

// URL de base de l'API backend (injectee par config.js sur Vercel).
// Vide = meme origine (cas du backend Docker qui sert aussi /ui).
const API_BASE = (window.__API_BASE__ || "").replace(/\/+$/, "");

const nombre = (valeur) =>
  typeof valeur === "number" ? new Intl.NumberFormat("fr-FR").format(valeur) : "-";

const note = (valeur) =>
  typeof valeur === "number" ? valeur.toFixed(2).replace(".", ",") : "-";

const pourcent = (valeur) =>
  typeof valeur === "number" ? `${(valeur * 100).toFixed(1).replace(".", ",")} %` : "-";

function erreur(message) {
  const zone = $("#erreur");
  zone.textContent = message;
  zone.hidden = !message;
}

async function api(chemin) {
  const reponse = await fetch(`${API_BASE}${chemin}`, { headers: { accept: "application/json" } });
  const corps = await reponse.json().catch(() => ({}));
  if (!reponse.ok) throw new Error(corps.error || `HTTP ${reponse.status}`);
  return corps;
}

/** Construit un tableau a partir d'en-tetes et de lignes (valeurs texte ou noeuds). */
function tableau(entetes, lignes) {
  const table = document.createElement("table");
  const thead = table.createTHead().insertRow();
  for (const entete of entetes) {
    const cellule = document.createElement("th");
    cellule.textContent = entete;
    thead.append(cellule);
  }
  const corps = table.createTBody();
  for (const ligne of lignes) {
    const ligneDom = corps.insertRow();
    for (const valeur of ligne) {
      const cellule = ligneDom.insertCell();
      if (valeur instanceof Node) cellule.append(valeur);
      else cellule.textContent = valeur === undefined || valeur === null ? "-" : String(valeur);
    }
  }
  return table;
}

function bloc(titre) {
  const titreDom = document.createElement("p");
  titreDom.className = "titre-bloc";
  titreDom.textContent = titre;
  return titreDom;
}

function message(texte) {
  const p = document.createElement("p");
  p.className = "vide";
  p.textContent = texte;
  return p;
}

function vider(...selecteurs) {
  for (const selecteur of selecteurs) $(selecteur).replaceChildren();
}

/** Rend une liste de cartes de synthese. */
function cartes(conteneur, entrees) {
  const zone = $(conteneur);
  zone.replaceChildren();
  for (const { valeur, libelle } of entrees) {
    const carte = document.createElement("div");
    carte.className = "carte";
    const valeurDom = document.createElement("span");
    valeurDom.className = "valeur";
    valeurDom.textContent = valeur;
    const libelleDom = document.createElement("span");
    libelleDom.className = "libelle";
    libelleDom.textContent = libelle;
    carte.append(valeurDom, libelleDom);
    zone.append(carte);
  }
}

/* ------------------------------- Vue d'ensemble ------------------------------ */

async function chargerEnsemble() {
  const [stats, cycles, promotions, filieres] = await Promise.all([
    api("/api/maquette/stats"),
    api("/api/maquette/cycles"),
    api("/api/analytics/moyennes-promotions"),
    api("/api/analytics/filieres"),
  ]);

  cartes("#cartes", [
    { valeur: nombre(stats?.etudiants), libelle: "dossiers etudiants" },
    { valeur: nombre(stats?.ues), libelle: "UE dans la maquette" },
    { valeur: nombre(stats?.prerequis), libelle: "relations de prerequis" },
    { valeur: nombre(stats?.suivis), libelle: "validations A_SUIVI" },
  ]);

  $("#promotions").replaceChildren(
    tableau(
      ["Promotion", "Effectif", "Moyenne", "Min", "Max", "Credits"],
      promotions.resultats.map((ligne) => [
        ligne.promotion,
        nombre(ligne.effectif),
        note(ligne.moyenne),
        note(ligne.moyenneMin),
        note(ligne.moyenneMax),
        note(ligne.creditsMoyens),
      ]),
    ),
  );

  $("#filieres").replaceChildren(
    tableau(
      ["Filiere", "Effectif", "Moyenne"],
      filieres.parFiliere.map((ligne) => [ligne.filiere, nombre(ligne.effectif), note(ligne.moyenne)]),
    ),
  );

  const zoneCycles = $("#cycles");
  if (cycles.cyclesDetectes === 0) {
    zoneCycles.replaceChildren(message("Aucun cycle : la maquette est un DAG valide."));
  } else {
    zoneCycles.replaceChildren(
      tableau(
        ["Cycle", "Longueur"],
        cycles.cycles.map((ligne) => [(ligne.cycle || []).join(" -> "), ligne.longueur]),
      ),
    );
  }
}

/* --------------------------------- Etudiants --------------------------------- */

async function chargerReleve(matricule) {
  const zone = $("#releve");
  zone.replaceChildren();
  if (!matricule) return;
  try {
    const releve = await api(`/api/students/${encodeURIComponent(matricule)}/releve`);
    cartes("#releve", [
      { valeur: `${releve.prenom} ${releve.nom}`, libelle: releve.matricule },
      { valeur: releve.filiere, libelle: `promotion ${releve.promotion}` },
      { valeur: note(releve.moyenneGenerale), libelle: "moyenne generale" },
      { valeur: nombre(releve.creditsValides), libelle: "credits valides" },
    ]);
    for (const semestre of releve.semestres || []) {
      zone.append(bloc(`${semestre.code} - ${semestre.annee}`));
      zone.append(
        tableau(
          ["UE", "Intitule", "Credits", "Note", "Validee"],
          (semestre.ues || []).map((ue) => [
            ue.code,
            ue.intitule,
            nombre(ue.credits),
            note(ue.note),
            ue.valide ? "oui" : "non",
          ]),
        ),
      );
    }
  } catch (e) {
    zone.replaceChildren(message(e.message));
  }
}

async function chargerSousMoyenne(seuil) {
  const zone = $("#sous-moyenne");
  zone.replaceChildren();
  try {
    const resultat = await api(`/api/students?moyenneMax=${encodeURIComponent(seuil)}&limit=50`);
    zone.append(bloc(`${nombre(resultat.nombre)} etudiants sous ${note(Number(seuil))} (50 premiers)`));
    zone.append(
      tableau(
        ["Matricule", "Nom", "Filiere", "Promotion", "Moyenne"],
        resultat.resultats.map((etudiant) => {
          const lien = document.createElement("button");
          lien.type = "button";
          lien.className = "lien";
          lien.textContent = etudiant.matricule;
          lien.addEventListener("click", () => {
            $("#matricule").value = etudiant.matricule;
            chargerReleve(etudiant.matricule);
            window.scrollTo({ top: 0, behavior: "smooth" });
          });
          return [
            lien,
            `${etudiant.prenom} ${etudiant.nom}`,
            etudiant.filiere,
            etudiant.promotion,
            note(etudiant.moyenneGenerale),
          ];
        }),
      ),
    );
  } catch (e) {
    zone.replaceChildren(message(e.message));
  }
}

/* ------------------------------ UE et prerequis ------------------------------ */

async function chargerUe(code) {
  const zoneUe = $("#ue");
  const zonePrerequis = $("#prerequis");
  const zoneBloques = $("#bloques");
  vider("#ue", "#prerequis", "#bloques");
  if (!code) return;

  try {
    const [fiche, prerequis, bloques] = await Promise.all([
      api(`/api/ues/${encodeURIComponent(code)}`),
      api(`/api/ues/${encodeURIComponent(code)}/prerequis`),
      api(`/api/ues/${encodeURIComponent(code)}/etudiants-bloques?limit=30`),
    ]);

    cartes("#ue", [
      { valeur: fiche.code, libelle: fiche.intitule },
      { valeur: nombre(fiche.credits), libelle: "credits" },
      { valeur: fiche.semestre, libelle: `semestre - ${fiche.filiere}` },
    ]);

    zonePrerequis.append(bloc(`Prerequis directs (${prerequis.directs.length})`));
    zonePrerequis.append(
      prerequis.directs.length
        ? tableau(
            ["Code", "Intitule", "Credits", "Semestre"],
            prerequis.directs.map((ue) => [ue.code, ue.intitule, nombre(ue.credits), ue.semestre]),
          )
        : message("Aucun prerequis direct."),
    );

    zonePrerequis.append(bloc(`Prerequis indirects (${prerequis.nombreIndirects})`));
    zonePrerequis.append(
      prerequis.indirects.length
        ? tableau(
            ["Code", "Intitule", "Distance"],
            prerequis.indirects.map((ue) => [ue.code, ue.intitule, nombre(ue.distance)]),
          )
        : message("Aucun prerequis indirect."),
    );

    zoneBloques.append(bloc(`Etudiants bloques (${nombre(bloques.nombre)})`));
    zoneBloques.append(
      bloques.resultats.length
        ? tableau(
            ["Matricule", "Nom", "Filiere", "UE manquantes"],
            bloques.resultats.map((etudiant) => [
              etudiant.matricule,
              `${etudiant.prenom} ${etudiant.nom}`,
              etudiant.filiere,
              (etudiant.manquantes || []).join(", "),
            ]),
          )
        : message("Aucun etudiant bloque par cette UE."),
    );
  } catch (e) {
    zoneUe.replaceChildren(message(e.message));
  }
}

/* --------------------------------- Reussite --------------------------------- */

async function chargerReussite() {
  const [reussite, goulots] = await Promise.all([
    api("/api/analytics/reussite-ue?limit=40"),
    api("/api/analytics/goulots?limit=15"),
  ]);

  $("#reussite-ue").replaceChildren(
    bloc(`Taux de reussite par UE (${reussite.resultats.length} UE les plus faibles)`),
    tableau(
      ["Code", "Intitule", "Presents", "Reussites", "Taux", "Moyenne"],
      reussite.resultats.map((ue) => [
        ue.code,
        ue.intitule,
        nombre(ue.presents),
        nombre(ue.reussites),
        pourcent(ue.tauxReussite),
        note(ue.moyenne),
      ]),
    ),
  );

  $("#goulots").replaceChildren(
    bloc("UE goulots d'etranglement (echecs x dependances du graphe)"),
    tableau(
      ["Code", "Intitule", "Taux", "Dependants directs", "Dependants transitifs", "Score"],
      goulots.resultats.map((ue) => [
        ue.code,
        ue.intitule,
        pourcent(ue.tauxReussite),
        nombre(ue.dependantsDirects),
        nombre(ue.dependantsTransitifs),
        note(ue.score),
      ]),
    ),
  );
}

/* --------------------------------- Navigation -------------------------------- */

const CHARGEURS = {
  ensemble: chargerEnsemble,
  etudiants: async () => {
    await chargerSousMoyenne(10);
  },
  ue: async () => {},
  reussite: chargerReussite,
};

const charges = new Set();

async function afficherVue(nom) {
  for (const bouton of document.querySelectorAll("#onglets button")) {
    bouton.classList.toggle("actif", bouton.dataset.vue === nom);
  }
  for (const vue of document.querySelectorAll(".vue")) {
    vue.classList.toggle("actif", vue.id === `vue-${nom}`);
  }
  erreur("");
  if (charges.has(nom)) return;
  try {
    await CHARGEURS[nom]();
    charges.add(nom);
  } catch (e) {
    erreur(`Chargement impossible : ${e.message}`);
  }
}

document.querySelectorAll("#onglets button").forEach((bouton) => {
  bouton.addEventListener("click", () => afficherVue(bouton.dataset.vue));
});

$("#form-releve").addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  chargerReleve($("#matricule").value.trim());
});

$("#form-sous-moyenne").addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  chargerSousMoyenne($("#seuil").value);
});

$("#form-ue").addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  chargerUe($("#code-ue").value.trim());
});

afficherVue("ensemble");
