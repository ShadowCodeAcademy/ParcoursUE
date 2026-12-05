import { createRandom } from "./prng.js";
import { weightedAverage, isPassed, round2, overallAverage, creditsValidated } from "./notes.js";

/**
 * Generateur deterministe du jeu de donnees ParcoursUE (E7).
 *
 * Volume cible :
 *   - 5 000 etudiants
 *   - 300 UE (6 filieres x 50 UE, S1 a S6)
 *   - 200 000 notes (5 000 etudiants x 5 semestres x 8 UE)
 *
 * La maquette (UE + prerequis) est ensuite chargee dans Neo4j, les dossiers
 * etudiant (notes regroupees par semestre) dans MongoDB.
 */

export const FILIERES = [
  { code: "GL", nom: "Genie Logiciel" },
  { code: "INFO", nom: "Informatique" },
  { code: "GC", nom: "Genie Civil" },
  { code: "GE", nom: "Genie Electrique" },
  { code: "GM", nom: "Genie Mecanique" },
  { code: "GQ", nom: "Genie des Procedes" },
];

export const SEMESTRES = ["S1", "S2", "S3", "S4", "S5", "S6"];

/** 8 UE pour S1..S5 (5 x 8 = 40 UE suivies par etudiant) puis 10 en S6. */
const UE_PAR_SEMESTRE = [8, 8, 8, 8, 8, 10];

const CREDITS = [6, 5, 5, 4, 4, 3, 3, 3, 3, 3];

const PRENOMS = [
  "Anicet", "Maiche", "Konny", "Brayan", "Cecile", "Dimitri", "Leontine",
  "Esdras", "Marie", "Linus", "Nadege", "Armand", "Rosine", "Blaise",
  "Clarisse", "Ibrahim", "Sylvie", "Ghislain", "Prisca", "Oumarou",
  "Josiane", "Bertrand", "Nafissatou", "Honore", "Larissa", "Damien",
  "Rabiatou", "Cedric", "Estelle", "Moussa",
];

const NOMS = [
  "Lisboubo", "Kemgang", "Njoya", "Tchoumi", "Bello", "Ngono", "Abdoulaye",
  "Fotso", "Djoumessi", "Ndam", "Mbarga", "Sali", "Yaya", "Biya",
  "Kouam", "Tchana", "Moussa", "Ngo Bassong", "Ewane", "Hamadou",
  "Djibrilla", "Nguefack", "Tchoumi", "Manga", "Oumarou", "Bakari",
  "Ntamack", "Sadjo", "Mefire", "Tchatchoua",
];

const MATIERES = {
  GL: [
    "Programmation orientee objet", "Algorithmique et complexite", "Bases de donnees",
    "Genie logiciel", "Architecture logicielle", "Reseaux informatiques",
    "Systemes d'exploitation", "Developpement web", "Tests et qualite logicielle",
    "Compilation",
  ],
  INFO: [
    "Structures de donnees", "Programmation systeme", "Intelligence artificielle",
    "Securite informatique", "Calcul formel", "Bases de donnees avancees",
    "Systemes distribues", "Vision par ordinateur", "Apprentissage automatique",
    "Theorie des langages",
  ],
  GC: [
    "Resistance des materiaux", "Mecanique des sols", "Betons et materiaux",
    "Hydraulique urbaine", "Topographie", "Structures metalliques",
    "Routes et chaussees", "Geotechnique", "Dessin technique", "Gestion de chantier",
  ],
  GE: [
    "Electrotechnique", "Electronique analogique", "Machines electriques",
    "Automatique", "Reseaux electriques", "Electronique numerique",
    "Regulation industrielle", "Energies renouvelables", "Instrumentation",
    "Installations electriques",
  ],
  GM: [
    "Thermodynamique appliquee", "Mecanique des fluides", "Conception mecanique",
    "Fabrication mecanique", "Science des materiaux", "Vibrations et acoustique",
    "Turbomachines", "Maintenance industrielle", "CAO/DAO", "Transferts thermiques",
  ],
  GQ: [
    "Genie des reacteurs", "Operations unitaires", "Chimie industrielle",
    "Thermodynamique chimique", "Biotechnologie", "Traitement des eaux",
    "Securite des procedes", "Qualite et HACCP", "Procedes agroalimentaires",
    "Modelisation des procedes",
  ],
};

const FILIERES_PAR_SEMESTRE = (filiere) => {
  const ues = [];
  for (let s = 0; s < SEMESTRES.length; s += 1) {
    for (let i = 0; i < UE_PAR_SEMESTRE[s]; i += 1) {
      ues.push({
        code: `UE-${filiere}-${(s + 1) * 100 + i + 1}`,
        filiere,
        semestre: SEMESTRES[s],
        matiere: MATIERES[filiere][(s * 3 + i) % MATIERES[filiere].length],
        credits: CREDITS[i % CREDITS.length],
      });
    }
  }
  return ues;
};

function buildUes(random) {
  const ues = [];
  for (const filiere of FILIERES) {
    const list = FILIERES_PAR_SEMESTRE(filiere.code);
    for (const ue of list) {
      ue.intitule = `${ue.matiere} (${ue.semestre})`;
      ue.prerequis = [];
      ues.push(ue);
    }
  }

  // Prerequis : uniquement vers un semestre anterieur de la meme filiere,
  // ce qui garantit un DAG par construction.
  for (const ue of ues) {
    const indexSemestre = SEMESTRES.indexOf(ue.semestre);
    if (indexSemestre === 0) continue;
    const semestrePrecedent = SEMESTRES[indexSemestre - 1];
    const candidats = ues.filter(
      (candidate) => candidate.filiere === ue.filiere && candidate.semestre === semestrePrecedent,
    );
    const nombre = 1 + (ue.code.charCodeAt(ue.code.length - 1) % 2);
    const choisis = random.shuffle(candidats).slice(0, Math.min(nombre, candidats.length));
    ue.prerequis = choisis.map((candidate) => candidate.code).sort();
  }

  return ues;
}

function buildStudents(random, ues, studentCount) {
  const uesParFiliereSemestre = new Map();
  for (const ue of ues) {
    const key = `${ue.filiere}|${ue.semestre}`;
    if (!uesParFiliereSemestre.has(key)) uesParFiliereSemestre.set(key, []);
    uesParFiliereSemestre.get(key).push(ue);
  }

  // Difficulte "pedagogique" stable par UE : certaines UE sont des goulots.
  const difficulte = new Map(
    ues.map((ue) => [ue.code, round2(random.normal(0, 1.8, -3, 3))]),
  );

  const students = [];
  let totalNotes = 0;

  for (let i = 0; i < studentCount; i += 1) {
    const filiere = FILIERES[i % FILIERES.length].code;
    const promotion = 2021 + (i % 5);
    const aptitude = random.normal(11.2, 2.4, 5, 17);
    const sexe = random.bool(0.48) ? "F" : "M";

    const semestres = [];
    for (let s = 0; s < 5; s += 1) {
      const semestre = SEMESTRES[s];
      const list = uesParFiliereSemestre.get(`${filiere}|${semestre}`) || [];
      const annee = promotion + Math.floor(s / 2);

      const uesSuivies = list.map((ue) => {
        const moyenne = Math.min(
          20,
          Math.max(0, aptitude + difficulte.get(ue.code) + random.normal(0, 2.6)),
        );
        const evaluations = [
          { type: "CC", note: round2(Math.min(20, Math.max(0, moyenne + random.normal(0, 2)))), coef: 0.4 },
          { type: "TP", note: round2(Math.min(20, Math.max(0, moyenne + random.normal(0, 2.5)))), coef: 0.2 },
          { type: "Examen", note: round2(Math.min(20, Math.max(0, moyenne + random.normal(0, 1.5)))), coef: 0.4 },
        ];
        const note = weightedAverage(evaluations);
        totalNotes += 1;
        return {
          code: ue.code,
          intitule: ue.intitule,
          credits: ue.credits,
          note,
          valide: isPassed(note),
          session: isPassed(note) ? "normale" : "normale",
          evaluations,
          saisiPar: `ENS-${String(random.int(1, 120)).padStart(3, "0")}`,
          saisieLe: new Date(Date.UTC(annee, 5 + s, 10 + random.int(0, 18))).toISOString(),
        };
      });

      semestres.push({ code: semestre, annee: `${annee}-${annee + 1}`, ues: uesSuivies });
    }

    const prenom = PRENOMS[(i * 7 + 3) % PRENOMS.length];
    const nom = NOMS[(i * 11 + 5) % NOMS.length];

    students.push({
      matricule: `ETU${String(promotion).slice(2)}${String(i + 1).padStart(4, "0")}`,
      nom,
      prenom,
      sexe,
      dateNaissance: new Date(Date.UTC(promotion - 20, (i % 12), 1 + (i % 27))).toISOString().slice(0, 10),
      filiere,
      promotion: String(promotion),
      niveau: 3,
      version: 1,
      semestres,
      moyenneGenerale: overallAverage(semestres),
      creditsValides: creditsValidated(semestres),
      creeLe: "2026-09-01T00:00:00.000Z",
    });
  }

  return { students, totalNotes, difficulte };
}

export function buildDataset({ seed = 20260709, students: studentCount = 5000 } = {}) {
  const random = createRandom(seed);
  const ues = buildUes(random);
  const { students, totalNotes } = buildStudents(random, ues, studentCount);

  return {
    seed,
    filieres: FILIERES,
    ues,
    students,
    stats: {
      etudiants: students.length,
      ues: ues.length,
      notes: totalNotes,
      prerequis: ues.reduce((sum, ue) => sum + ue.prerequis.length, 0),
      filieres: FILIERES.length,
    },
  };
}

export default buildDataset;
