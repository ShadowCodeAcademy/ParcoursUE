# ParcoursUE - scolarité et prérequis

**Rapport de projet - IFT533 Bases de données non structurees (NoSQL)**
Université de Ngaoundere - Institut Universitaire de Technologie
Licence 3 Génie Logiciel - Semestre 1 - Année académique 2026-2027

| | |
| --- | --- |
| Sujet | **P09 - ParcoursUE : scolarité et prérequis** |
| Binome | LISSOUBO SOBSOUKA Anicet Maiche, KEMGANG KONNY |
| Bases retenues | MongoDB 8.0 (principale) + Neo4j 5 (secondaire) |
| Notion mise en avant | Graphe de prérequis, détection de cycles |
| Dépôt | `ift533-2026-p09-parcoursue` (licence MIT) |
| Enseignant | Daouda HASSANA DAOUDA, MSc Computer Science, Lecturer |

---

## Résumé

ParcoursUE est une application de suivi de la scolarité pour un établissement
fictif. Elle conserve les dossiers et les notes des étudiants, la maquette des
unites d'enseignement (UE) et leurs prérequis, vérifie qu'un étudiant possede
les prérequis d'une UE avant de l'y inscrire, détecte les incohérences de
maquette (cycles) et produit des analyses de réussite.

Le projet associe deux familles NoSQL : **documentaire** (MongoDB) pour le
dossier étudiant, lu et agrégé comme un tout, et **graphe** (Neo4j) pour la
maquette et les parcours, ou les questions posees sont des chemins. MongoDB est
déployé en jeu de répliques à trois nœuds, avec keyfile et utilisateur
authentifie ; Neo4j heberge 300 UE, 5 000 étudiants et 200 000 relations de
validation. L'API REST expose dix requêtes métier, une saisie de note protegee
par verrouillage optimiste, des analyses d'agrégation et un contrôle
d'inscription. Un générateur à graine fixe reproduit le jeu de données à
l'identique.

**Mots-cles** : NoSQL, MongoDB, Neo4j, graphe de prérequis, détection de
cycles, replica set, verrouillage optimiste, agrégation, CAP.

### Declaration d'usage des outils d'IA

Conformement aux règles du dépôt : des assistants de programmation (agent
Codebuff) ont ete utilises pour la mise en forme du code, la redaction des
tests et la relecture du rapport. Chaque membre du binome est capable
d'expliquer et de modifier n'importe quelle partie du code, et a participé aux
choix de modélisation, aux expériences et à la validation.

### Table des matieres

1. Introduction
2. Analyse des besoins
3. Choix des bases (E1)
4. Modélisation (E2)
5. Architecture et déploiement (E3)
6. Implementation : API et requêtes
7. Distribution, concurrence et cohérence (E4, E5)
8. Traitements analytiques et performances (E6, E8)
9. Guide de reproduction (E12)
10. Limites, difficultés et perspectives
11. Bibliographie
12. Annexes

---

## 1. Introduction

### 1.1 Contexte

Dans un établissement universitaire, la scolarité repose sur trois objets :
le **dossier de l'étudiant** (identite, notes, crédits), la **maquette**
(les UE, leurs crédits, leurs prérequis) et les **règles d'inscription**
(« ne peut s'inscrire à UE-GL-601 que l'étudiant ayant validé UE-GL-201 »).
Les outils tabulaires classiques traitent bien les deux premiers objets mais
expriment mal le troisieme : la question « quels prérequis manquent, directs
et indirects ? » est un parcours de profondeur variable, et « la maquette
contient-elle un cycle ? » est une propriété structurelle.

### 1.2 Probleme

Le projet répond à quatre difficultés concrètes :

1. **Lecture par dossier** : afficher un relevé complet (5 semestres, 40 UE,
   évaluations) en une seule operation, sans jointure.
2. **Parcours de graphe** : prérequis directs et indirects, étudiants bloqués,
   plus court chemin vers une UE de fin de cycle.
3. **Integrite de la maquette** : détecter les cycles qui rendraient une UE
   inaccessible.
4. **Exploitation** : taux de réussite, moyennes par promotion, UE goulots
   d'etranglement, tout en restant reproductible et demonstrable en cinq
   commandes sur une machine neuve.

### 1.3 Objectifs

- Modéliser les données à partir des requêtes, et non l'inverse.
- Déployer une base distribuée et mesurer son comportement en panne.
- Traiter la concurrence sur la saisie de notes sans perdre d'écriture.
- Fournir une API REST documentée, des tests et une démonstration rejouable.
- Justifier chaque choix face à une solution relationnelle.

---

## 2. Analyse des besoins

### 2.1 Acteurs

| Acteur | Besoins | Droits |
| --- | --- | --- |
| Étudiant | consulter son relevé, ses prérequis manquants | lecture (Q1, Q2, Q4) |
| Enseignant | saisir une note, consulter une UE | écriture `x-api-key` + version |
| Service de scolarité | vérifier une inscription, editer les listes | Q3, Q5, Q7 |
| Responsable pédagogique | analyser la réussite, valider la maquette | Q6, Q8, Q9, Q10 |
| Administrateur | déployer, sauvegarder, experimenter la panne | scripts, Docker |

### 2.2 Fonctionnalites

| Code | Fonctionnalite | Etat |
| --- | --- | --- |
| F1 | Dossier étudiant avec notes regroupees par semestre | réalisé (MongoDB) |
| F2 | Maquette des UE et graphe des prérequis | réalisé (Neo4j) |
| F3 | Contrôle d'inscription : prérequis manquants | réalisé (`POST /api/inscriptions/verifier`) |
| F4 | Détection des cycles de prérequis | réalisé (`GET /api/maquette/cycles`, APOC + repli DFS) |
| F5 | Relevé de notes et calcul de moyenne | réalisé (moyennes ponderees par crédits) |
| + | Saisie de note avec version optimiste | réalisé (E5) |
| + | Analyses de réussite, goulots, promotions | réalisé (E6) |

### 2.3 Requêtes métier numerotees (E2)

| Code | Requête | Base | Fréquence estimee |
| --- | --- | --- | --- |
| Q1 | relevé d'un étudiant | MongoDB | très forte (consultation) |
| Q2 | prérequis directs et indirects d'une UE | Neo4j | forte |
| Q3 | étudiants bloqués par une UE | Neo4j | moyenne (campagne d'inscription) |
| Q4 | parcours le plus court vers une UE de fin de cycle | Neo4j | moyenne |
| Q5 | étudiants à moyenne inférieure à 10 | MongoDB | moyenne |
| Q6 | taux de réussite et moyenne par UE | MongoDB | période de deliberation |
| Q7 | contrôle d'inscription (prérequis manquants) | Neo4j | forte (pic d'inscription) |
| Q8 | UE goulots (échecs x dépendants) | MongoDB + Neo4j | faible |
| Q9 | moyenne et effectif par promotion | MongoDB | faible |
| Q10 | cycles de prérequis (maquette) | Neo4j | faible (edition de maquette) |

### 2.4 Volumes

| Entite | Volume cible | Volume généré |
| --- | --- | --- |
| Étudiants | 5 000 | 5 000 |
| UE | 300 | 300 |
| Notes | 200 000 | 200 000 |
| Relations de validation (Neo4j) | non impose | 200 000 |
| Prérequis | non imposé | 300 à 600 |

Hypotheses de dimensionnement : 40 résultats d'UE par étudiant (5 semestres de
8 UE), 6 filières, 50 UE par filière réparties de S1 à S6.

### 2.5 Exigences non fonctionnelles

- **Reproductibilité** : graine fixe, aucun fichier volumineux versionne.
- **Reprise** : l'API attend les bases au demarrage (retentatives).
- **Sécurité** : authentification des deux moteurs, cle d'API sur les
  écritures, aucun secret versionne.
- **Observabilite** : `GET /api/health` vérifie les deux bases ; journal
  d'audit `audit_logs` pour les saisies acceptees et refusees.

### 2.6 Contraintes du projet

| Contrainte | Origine | Consequence sur la conception |
| --- | --- | --- |
| Trois semaines, deux membres | énoncé | périmètre limité à dix requêtes, pas d'interface web |
| Données fictives uniquement | énoncé | générateur déterministe, aucun fichier de données versionne |
| Machine neuve avec Git et Docker | E12 | API et bases en conteneurs, aucune installation hote |
| Volume 5 000 / 300 / 200 000 | fiche P09 | générateur par lots, index multikey |
| Neo4j Community | image officielle | E3 porte sur MongoDB, Neo4j en instance unique |
| Dépôt public | énoncé | licence MIT, secrets dans `.env` ignore |
| Deux membres peuvent être questionnes sur tout | énoncé | code court, services separes, tests explicites |

### 2.7 Recits utilisateurs

| # | Recit | Requête(s) |
| --- | --- | --- |
| U1 | « En tant qu'étudiant, je consulte mon relevé et ma moyenne. » | Q1 |
| U2 | « En tant que service de scolarité, je vérifie qu'un étudiant peut s'inscrire à une UE. » | Q7, Q2 |
| U3 | « En tant que responsable, je vois quelles UE bloquent le plus d'étudiants. » | Q3, Q8 |
| U4 | « En tant qu'enseignant, je saisis une note sans ecraser celle d'un collegue. » | E5 |
| U5 | « En tant que responsable de maquette, je détecte une incohérence de prérequis. » | Q10, Q4 |

Chaque recit se traduit par au moins un endpoint et un test : c'est le fil
conducteur entre l'analyse des besoins et l'implementation.

---

## 3. Choix des bases (E1)

### 3.1 Familles retenues

**MongoDB (documentaire, principale).** Le dossier étudiant est un agregat :
identite, semestres, résultats d'UE, évaluations. Il est lu en entier (Q1),
filtre sur des valeurs dérivées (Q5, Q9) et agrégé par UE (Q6). Le modèle
documentaire permet de tout lire en une requête et d'indexer les chemins
imbriques (`semestres.ues.code`).

**Neo4j (graphe, secondaire).** Les prérequis forment un graphe oriente de
profondeur variable. Q2 est une fermeture transitive, Q3 un parcours inverse
filtre sur un attribut de relation, Q4 un plus court chemin, Q10 une détection
de cycle. Ces operations sont exprimees en quelques lignes de Cypher.

### 3.2 Comparaison avec une solution relationnelle

| Critere | Relationnel (PostgreSQL) | Notre solution |
| --- | --- | --- |
| Q1 relevé | 4 jointures (`etudiants`, `semestres`, `notes`, `evaluations`) ou vues materialisees | 1 lecture de document |
| Q5 moyenne < 10 | colonne calculée + index, très efficace | champ dérivé + index, équivalent |
| Q6 taux par UE | `GROUP BY` sur 200 000 lignes, excellent | `$unwind` + `$group`, équivalent |
| Q2 prérequis transitifs | `WITH RECURSIVE`, correct mais verbeux et coûteux à mesure que la profondeur augmente | parcours natif, requête déclarative |
| Q3 bloqués | recursive + jointure sur notes, plan complexe | 1 motif Cypher |
| Q4 plus court chemin | extension `pgRouting` ou recursive manuelle | `shortestPath` natif |
| Q10 cycles | recursive + test de retour sur soi, difficile à optimiser | `apoc.nodes.cycles` |
| Integrite de la maquette | contrainte `CHECK` impossible (DAG), trigger | verifiable par requête, pas de contrainte native non plus |
| Transactions multi-entites | **excellent** (ACID complet) | MongoDB multi-documents seulement, pas inter-bases |
| Evolutivite du schéma | migration `ALTER TABLE` | ajout de champ / de propriété |

**Ce qu'un relationnel ferait mieux** : l'atomicite inter-entites. Chez nous,
une saisie de note met à jour le document étudiant puis met à jour la relation
`A_SUIVI` ; une panne entre les deux laisserait le graphe en retard. Le projet
assume cette fenetre (section 7.3) car aucune requête ne melange les deux bases
dans une même decision d'inscription sans relire MongoDB.

**Ce qu'un relationnel ferait moins bien** : les parcours de profondeur
variable. Les CTE recursives de PostgreSQL fonctionnent, mais la lisibilite et
l'optimisation (index de graphe, chemins les plus courts) sont nettement moins
directes, et le modèle relationnel du graphe (table d'aretes) ne capture pas la
semantique des chemins.

**Pourquoi pas Cassandra ?** Le motif d'acces principal (dossier complet,
agrégation par UE) n'est pas une serie temporelle ni un partitionnement par cle
large ; les lectures multi-lignes et les agrégations y seraient couteuses.

**Pourquoi pas Redis ?** Aucun besoin de cache ou de compteur critique dans la
fiche ; l'ajouter aurait complexifie le déploiement sans servir une requête.

---

## 4. Modélisation (E2)

Le détail complet (schémas Mermaid, index, justification) est dans
`docs/modele/modele.md`. Cette section en résumé les decisions.

### 4.1 Agregats

Un **agregat = un dossier étudiant**. Ses frontieres sont dictees par la
lecture : le relevé (Q1) charge l'étudiant, ses semestres, ses résultats d'UE
et ses évaluations. Les notes sont donc **imbriquees**, regroupees par
semestre (motif « bucket »), ce qui borne la croissance du document (environ
8 à 10 Ko, très loin des 16 Mo autorisés) et donne naturellement les moyennes
semestrielles.

### 4.2 Références et denormalisation

| Donnée | Emplacement | Justification |
| --- | --- | --- |
| Code, intitulé, crédits de l'UE | dupliqués dans le résultat d'UE | évite une jointure à chaque relevé ; la maquette change rarement |
| Maquette et prérequis | Neo4j uniquement | source unique, évite deux vérités |
| `moyenneGenerale`, `creditsValides` | champs dérivés du document | Q5 filtre et trie sur un index |
| Identite de l'étudiant | dupliquee en propriétés du nœud `Etudiant` | Q3 renvoie directement nom et promotion |
| `note`, `valide` | propriétés de la relation `A_SUIVI` | Q3 et Q7 n'ont pas besoin de rejoindre MongoDB |

### 4.3 Cle de partitionnement / distribution

Le sujet P09 ne demande pas de sharding. La distribution retenue est un
**jeu de répliques** : toutes les écritures vont au primaire, les lectures
peuvent être servies par un secondaire. Si un partitionnement devenait
nécessaire, la cle naturelle serait `filiere + promotion` (ou `matricule`) pour
`students`, car toutes les requêtes filtrent par cohorte ; l'index compose
`filiere_promotion` matérialisé déjà ce motif de lecture.

### 4.4 Graphe

`(:UE)-[:PREREQUIS_DE]->(:UE)` (sens « a est prérequis de b »),
`(:Etudiant)-[:A_SUIVI {note, valide}]->(:UE)`, `(:Filiere)-[:PROPOSE]->(:UE)`.
Contraintes d'unicite sur `UE.code`, `Etudiant.matricule`, `Filiere.code` et
index sur `UE.semestre` et `Etudiant.promotion`.

### 4.5 Pieges evites

| Piege | Pourquoi il est tentant | Ce que nous faisons |
| --- | --- | --- |
| Un seul document étudiant de 40 notes **sans regroupement** | une seule collection, simple | regroupement par semestre (motif bucket), requêtes ciblees `$[semestre]` |
| Dupliquer la maquette dans les deux bases | évite une requête Neo4j | une seule source (Neo4j), codes seuls dupliqués dans les résultats d'UE |
| Un `$lookup` systematique | reflexes relationnels | aucune jointure dans les lectures de dossier |
| Un index sur chaque champ | « ça ira plus vite » | cinq index seulement, chacun rattaché à une requête |
| Un tableau plat `notes[]` de 40 éléments | plus simple à écrire | perte de la synthèse semestrielle et des mises à jour ciblees |
| Des identifiants auto-générés partout | facilite l'insertion | `matricule` et `code` métier, lisibles et verifiables |

Ces choix se défendent en soutenance : chacun répond à une requête nommée,
aucun n'est la pour « faire NoSQL ».

---

## 5. Architecture et déploiement (E3)

### 5.1 Composants

```mermaid
graph TB
    subgraph Hote
        C[curl / navigateur]
    end
    subgraph Docker Compose
        API[API Node.js :3000]
        M1[(mongo1 primaire)]
        M2[(mongo2 secondaire)]
        M3[(mongo3 secondaire)]
        N4[(Neo4j 5 :7474/:7687)]
    end
    C --> API
    API -->|w=majority| M1
    M1 <-->|replication rs0| M2
    M1 <-->|replication rs0| M3
    API -->|bolt| N4
```

| Service | Image | Role |
| --- | --- | --- |
| `keyfile` | `mongo:8.0` | généré la cle interne du jeu de répliques (droits 400) |
| `mongo1/2/3` | `mongo:8.0` | jeu de répliques `rs0`, `--keyFile`, volumes dedies |
| `mongo-init` | `mongo:8.0` | `rs.initiate()` puis creation de l'utilisateur root |
| `neo4j` | `neo4j:5` | graphe, APOC active via `NEO4J_PLUGINS` |
| `api` | `node:22-slim` | API REST, image construite depuis `Dockerfile` |

### 5.2 Topologie et disponibilite

- Primaire `mongo1` (priorite 2), secondaires `mongo2` et `mongo3`
  (priorite 1) : en cas d'arrêt du primaire, un secondaire est elu.
- L'API écrit avec `w: "majority"` : une écriture n'est acquittee qu'après
  réplication sur la majorite (2 nœuds sur 3).
- Neo4j Community ne se distribue pas ; conformement à l'énoncé, E3 porte sur
  MongoDB.

### 5.3 Sécurité (E11)

MongoDB demarre avec `--keyFile` : l'authentification interne entre nœuds est
obligatoire, et un utilisateur `root` est créé à l'initialisation. L'URI de
l'API contient `authSource=admin` et `replicaSet=rs0`. Neo4j utilise
`NEO4J_AUTH`. Les valeurs viennent de `.env` (ignore par Git) ; `.env.example`
documente les variables sans secret. L'API exige `x-api-key` sur les
écritures.

---

## 6. Implementation : API et requêtes

### 6.1 Organisation du code

```
src/domain/     logique pure (PRNG, calcul de moyennes, detection de cycles)
src/db/         connexions, schema physique (validateurs, index, contraintes)
src/services/   acces aux donnees et regles metier
src/routes/     surface REST
src/seed/       generateur et chargement
```

La separation permet de tester la logique sans base : 27 tests unitaires
s'executent sans MongoDB ni Neo4j.

### 6.2 Requête Q1 - relevé

```js
const document = await students().findOne({ matricule }, { projection: { _id: 0 } });
return { ...document, moyenneGenerale: overallAverage(document.semestres),
         creditsValides: creditsValidated(document.semestres),
         moyennesSemestres: /* moyenne ponderee par semestre */ };
```

Une lecture, aucun `$lookup`, moyennes recalculées à la lecture (elles restent
aussi stockees pour Q5).

### 6.3 Requête Q2 - prérequis indirects

```cypher
MATCH chemin = (x:UE)-[:PREREQUIS_DE*1..10]->(u:UE {code: $code})
WITH x, min(length(chemin)) AS distance
RETURN x.code AS code, x.intitule AS intitule, distance
ORDER BY distance, code
```

La borne `1..10` protégé des chemins infinis (utile en presence d'un cycle
injecte) et `min(length(...))` ne garde que la distance la plus courte par UE.

### 6.4 Requête Q3 - étudiants bloqués

```cypher
MATCH (u:UE {code: $code})<-[:PREREQUIS_DE*1..8]-(p:UE)<-[s:A_SUIVI]-(e:Etudiant)
WHERE s.valide = false
WITH e, collect(DISTINCT p.code) AS manquantes
RETURN e.matricule, e.nom, manquantes, size(manquantes) AS nombre
ORDER BY nombre DESC, nom LIMIT $limit
```

### 6.5 Requête Q4 - plus court chemin

```cypher
MATCH (e:Etudiant {matricule: $matricule})-[:A_SUIVI {valide: true}]->(depart:UE)
MATCH chemin = shortestPath((depart)-[:PREREQUIS_DE*1..8]->(cible:UE {code: $code}))
RETURN depart.code AS depuis, [n IN nodes(chemin) | n.code] AS parcours,
       length(chemin) AS etapes
ORDER BY etapes, depuis LIMIT $limit
```

Le parcours part des UE déjà validees par l'étudiant : c'est le chemin de
progression le plus court, pas un chemin abstrait dans la maquette.

### 6.6 Requête Q7 - contrôle d'inscription

```cypher
MATCH (u:UE {code: $code})
OPTIONAL MATCH (p:UE)-[:PREREQUIS_DE]->(u)
WITH u, p WHERE p IS NOT NULL
OPTIONAL MATCH (e:Etudiant {matricule: $matricule})-[s:A_SUIVI]->(p)
RETURN p.code, p.intitule, s.note, coalesce(s.valide, false) AS valide
```

L'API répond `200` si tous les prérequis sont valides, `403` sinon en listant
les manquants ; chaque appel est journalise dans `audit_logs`.

### 6.7 F4 - détection de cycles

Deux strategies : `apoc.nodes.cycles` si l'extension est chargee, sinon repli
sur un parcours en profondeur local (`src/domain/cycles.js`) exécute sur les
aretes extraites du graphe. Le repli est teste unitairement (cycle simple,
boucle sur soi, limite de résultats). Pour la démonstration :
`node scripts/cycle.js --add` injecte une dépendance S6 -> S1, `--remove`
la retire.

### 6.8 Pipeline Q6 - taux de réussite par UE

```js
students().aggregate([
  { $unwind: "$semestres" },
  { $unwind: "$semestres.ues" },
  { $group: { _id: "$semestres.ues.code",
              presents: { $sum: 1 },
              reussites: { $sum: { $cond: [{ $eq: ["$semestres.ues.valide", true] }, 1, 0] } },
              moyenne: { $avg: "$semestres.ues.note" } } },
  { $project: { tauxReussite: { $round: [{ $divide: ["$reussites", "$presents"] }, 4] } } },
  { $sort: { tauxReussite: 1 } },
]);
```

Lecture étape par étape : `$unwind` deplie les 5 semestres de chaque
document, puis les 8 résultats d'UE de chaque semestre ; `$group` regroupe
par code d'UE ; `$cond` transforme un booleen en 0/1 pour sommer les
réussites ; `$round` évite les taux à quinze décimales dans le JSON. Le tri
croissant place les UE les plus difficiles en tete, ce qui alimente Q8.

### 6.9 Sécurité applicative

- **Mots de passe et cles** : uniquement dans `.env` (ignore), modèle
  `.env.example` versionne sans valeur sensible.
- **Écritures protégées** : `x-api-key` compare à `API_KEY` ; un appel sans
  cle renvoie `401` avant toute lecture en base.
- **Injection** : les requêtes Cypher sont parametrees (`$code`, `$matricule`),
  les filtres MongoDB sont construits à partir de valeurs typées ; aucune
  concatenation de chaîne dans une requête.
- **Projections** : les listes excluent `_id` et ne renvoient que les champs
  utiles (`PROJECTION_LISTE`).
- **Tracabilite** : `audit_logs` conserve les saisies acceptees et les conflits
  de version, avec auteur, horodatage et versions.
- **Validation** : `$jsonSchema` refuse une note hors bornes ou un semestre
  inconnu, en plus de la validation applicative.

### 6.10 E5 - saisie de note et verrouillage optimiste

```js
const result = await students().updateOne(
  { matricule, version, "semestres.ues.code": code },
  { $set: { "semestres.$[s].ues.$[u].note": note,
            "semestres.$[s].ues.$[u].valide": note >= 10 },
    $inc: { version: 1 } },
  { arrayFilters: [{ "s.ues.code": code }, { "u.code": code }] },
);
if (result.matchedCount === 0) { /* 404 ou 409 avec versions */ }
```

La version est portee par le document ; une écriture concurrente avec une
version périmée ne correspond plus au filtre. La réponse `409` indique la
version courante et la note actuelle, ce qui permet à l'enseignant de recharger
puis de renvoyer sa saisie. Les champs dérivés (`moyenneGenerale`,
`creditsValides`) sont recalcules après l'écriture.

### 6.11 Interface web servie par l'API

L'API sert aussi une page statique sur `GET /ui` (`src/public/` : `index.html`,
`app.css`, `app.js`). Aucun build, aucune bibliotheque, aucun service de plus :
le navigateur consomme les routes GET decrites ci-dessus.

| Vue | Contenu | Routes |
| --- | --- | --- |
| Vue d'ensemble | volumetrie du graphe, moyennes par promotion, filieres, cycles | `/api/maquette/stats`, `/api/maquette/cycles`, `/api/analytics/moyennes-promotions`, `/api/analytics/filieres` |
| Étudiants | relevé complet par matricule, étudiants sous la moyenne | `/api/students/:matricule/releve`, `/api/students?moyenneMax=` |
| UE et prérequis | fiche, prérequis directs et indirects, étudiants bloqués | `/api/ues/:code`, `/api/ues/:code/prerequis`, `/api/ues/:code/etudiants-bloques` |
| Réussite | taux de réussite par UE, UE goulots | `/api/analytics/reussite-ue`, `/api/analytics/goulots` |

L'interface est en lecture seule : `POST /api/notes` (E5) reste protégé par
`x-api-key` et n'est pas appelé depuis la page, qui n'embarque donc aucune clé.

---

## 7. Distribution, concurrence et cohérence (E4, E5)

### 7.1 Protocole de l'expérience de panne

`scripts/panne.js` écrit en continu dans `epreuve` (une écriture toutes les
50 ms) avec un `writeConcern` donné. L'opérateur arrête le primaire affiche :

```bash
docker compose exec api node scripts/panne.js --w=1 --duration=90
# second terminal
docker compose stop mongo1     # puis  docker compose start mongo1
```

Le script mesure : écritures acquittées, écritures en erreur, durée
d'indisponibilite percue (première erreur -> reprise), documents reellement
presents après la reprise (écritures perdues), primaire avant et après.

**Variante perte.** Le protocole ci-dessus ne peut pas perdre d'écriture : le
pilote rejoue l'écriture sur le nouveau primaire. Pour rendre la perte
observable, trois conditions sont réunies - celles du risque structurel de
`w: 1` : aucune réplique disponible au moment de l'accusé de réception, rejeu
désactivé (`retryWrites=false`), et mort brutale du primaire (SIGKILL).

```bash
# terminal 1 : écriture w:1 sans rejeu, en connexion directe sur le primaire
docker compose exec api node scripts/panne.js --w=1 --retryWrites=false --duration=70
# terminal 2 : couper la réplication en cours d'écriture
docker compose stop mongo2 mongo3
# dès que le primaire perd la majorité (première erreur "not primary") :
docker compose kill mongo1          # SIGKILL, pas un arret propre
docker compose start mongo2 mongo3  # election entre les deux secondaires
# terminal 1 : comptage sur le nouveau primaire
docker compose exec api node scripts/panne.js --verify=<tag> --expected=<acquittées>
```

La connexion est directe (`directConnection=true`) parce que les noms des
conteneurs arrêtés ne sont plus résolus par le DNS de Docker : sans cela le
pilote échoue avant d'écrire. Le comptage se fait sur le nouveau primaire, avec
le nombre d'écritures acquittées affiché par la passe d'écriture : c'est la
seule façon de voir la perte, un comptage sur le nœud disparu étant impossible.

### 7.2 Résultats

Mesures relevees sur un poste Windows 11 (8 Go de RAM, Docker Desktop,
image `mongo:4.4`, trois nœuds sur le même hote), 120 s d'écriture a
intervalle de 50 ms, arrêt du primaire (`mongo1`) 30 s après le debut puis
redémarrage 45 s plus tard.

| Mesure | `w: 1` | `w: "majority"` |
| --- | --- | --- |
| Écritures acquittees | 1 383 | 1 470 |
| Écritures en erreur | 0 | 0 |
| Indisponibilite percue (ms) | 0 | 0 |
| Écritures perdues | 0 | 0 |
| Latence moyenne d'écriture | 28,9 ms | 30,6 ms |
| Primaires observes | `mongo1` -> `mongo2` | `mongo1` -> `mongo2` |

Dans les deux cas le primaire `mongo1` a bien été arrêté en cours de test,
l'élection a porté `mongo2` au rôle de primaire et les écritures ont repris
sans que le script ne voie d'erreur : le pilote (`retryWrites` actif) rejoue
l'écriture sur le nouveau primaire tant que la fenêtre
`serverSelectionTimeoutMS` n'est pas dépassée. Aucune écriture n'a donc été
perdue ici, même avec `w: 1`. C'est un résultat **honnête a reporter tel quel** :
sur un seul hote, avec un primaire qui redemarre aussitôt et un pilote qui
reessaie, la fenêtre de perte reelle est très étroite. Le risque de perte avec
`w: 1` reste structurel (une écriture acquittee par le primaire seul peut
disparaître si ce primaire meurt avant replication) ; la variante perte
décrite ci-dessus le rend mesurable.

**Variante perte (mesure).** Même poste, écriture `w: 1` avec
`retryWrites=false`, secondaires arrêtés en cours d'écriture (29 s après le
lancement du script), primaire tué par `SIGKILL` au premier `not primary`,
36 s plus tard.

| Mesure | `w: 1` sans rejeu |
| --- | --- |
| Écritures acquittees | 569 |
| Écritures en erreur (`not primary`) | 197 |
| Documents sur le nouveau primaire | 441 |
| **Écritures perdues** | **128** |
| Indisponibilite percue | 27 860 ms |
| Latence moyenne d'écriture | 28,5 ms |
| Primaires observes | `mongo1` -> `mongo2` |
| Après retour de `mongo1` | 441 : les 128 écritures ont été annulées au rollback |

Les 128 écritures perdues sont celles acquittées entre l'arrêt effectif de la
réplication et la perte de majorité : elles n'existaient que sur `mongo1`, le
pilote ne les a pas rejouées, et l'élection de `mongo2` les a définitivement
remplacées. Quand `mongo1` redémarre, il effectue un rollback de ces ops et
rejoint l'ensemble avec 441 documents ; le total ne remonte jamais à 569.
C'est la démonstration du compromis AP de `w: 1` : le client a reçu un accusé
de réception pour une écriture qui n'a pas survécu.

Ce que les chiffres montrent quand même : **+5,9 % de latence moyenne** avec
`w: "majority"` (30,6 ms contre 28,9 ms), et 6 % d'écritures acquittees en
moins (1 470 contre 1 383 nombre d'écritures réussies sur la même durée), soit
le prix paye pour la durabilite.

*Protocole* : même duree, même intervalle, même nœud arrêté. Le primaire est
replace par un secondaire après élection (delai typique de quelques secondes
avec `electionTimeoutMillis` par defaut).

### 7.3 Interpretation CAP / PACELC

**CAP.** Pendant la panne, le système ne peut pas être à la fois cohérent et
disponible pour toutes les écritures : MongoDB choisit la **cohérence** des que
l'on exige la majorite (CP) et accepte de refuser les écritures jusqu'a
l'élection. Avec `w: 1`, l'écriture est acquittee par le primaire seul : le
système reste disponible (AP) mais une bascule peut effacer des écritures non
repliquees - c'est exactement ce que mesure la colonne « écritures perdues ».

**PACELC.** Hors panne (E = else), le compromis porte sur la **latence** :
`w: "majority"` ajoute un aller-retour vers un secondaire à chaque écriture.
`w: 1` est plus rapide mais ne garantit pas la durabilite. Le choix du projet
est `w: "majority"` pour les notes : perdre une note est inacceptable, alors
qu'une latence de quelques millisecondes ne l'est pas.

**Côté Neo4j**, la cohérence est immédiate (une seule instance) ; la
disponibilite depend du seul conteneur, ce qui est acceptable pour une donnée
de référentiel (maquette) rechargeable par le seed.

**Fenetre d'incohérence entre les deux bases.** Une saisie de note écrit
MongoDB puis la relation `A_SUIVI`. Entre les deux, Q3 peut ignorer la nouvelle
note. La fenetre est de l'ordre de la milliseconde en fonctionnement normal,
et se referme au prochain seed ou par rejeu applicatif. Le projet assume ce
choix : les decisions d'inscription (Q7) lisent le graphe, mais un etat
« valide » faux négatif conduit à un refus temporaire, jamais à une inscription
indue.

### 7.4 Retour à la normale après une panne

Le scénario complet comporte quatre étapes, reproduites par le script et
verifiables à la main :

1. **Arrêt du primaire.** Les écritures échouent avec une erreur de sélection
   de serveur ou de write concern. Avec `w: 1`, certaines écritures ont pu être
   acquittees juste avant l'arrêt sans avoir ete repliquees.
2. **Élection.** Les secondaires detectent l'absence de primaire après
   `electionTimeoutMillis` (10 s par defaut) et elisent un nouveau primaire.
   La duree percue par le client inclut la détection de panne et le choix du
   candidat le plus à jour.
3. **Reprise des écritures.** Le pilote se reconnecte au nouveau primaire ; le
   script enregistre l'horodatage de la première écriture acceptee et en deduit
   l'indisponibilite percue.
4. **Retour du nœud arrêté.** Au redemarrage, le nœud se resynchronise à
   partir du primaire (initial sync ou rattrapage de l'oplog). Contrairement à
   Cassandra, MongoDB n'a pas de « hinted handoff » : les écritures manquees
   sont rejouées depuis l'oplog, ce qui explique un court pic d'activité.

```bash
docker compose start mongo1
docker compose exec mongo1 mongosh -u parcoursue -p <motdepasse> \
  --authenticationDatabase admin --eval 'rs.status().members.map(m => m.name + " " + m.stateStr)'
```

Le script `scripts/panne.js` mesure ces étapes ; `scripts/bench.js` vérifie
ensuite que les index n'ont pas ete perdus (ils sont recrees par le seed et par
`npm run init:db`).

### 7.5 Mises à jour concurrentes (E5)

Trois scénarios sont reproduits par `scripts/concurrence.js` :

1. **Sans contrôle** : deux lectures de la même version puis deux écritures ->
   les deux reussissent, la seconde écrase la première : **mise à jour perdue**.
2. **Version optimiste** : les deux écritures portent `{ version }` ; la
   première incremente la version, la seconde ne correspond plus et est
   rejetée (`matchedCount = 0`, HTTP 409).
3. **Via l'API** : deux `POST /api/notes` simultanes avec la même version
   renvoient `200` et `409` (vérifie par un test d'intégration).

Ce mecanisme remplace une transaction longue : il ne bloque pas la base, il
détecte le conflit et le rend visible à l'utilisateur, ce qui est le
comportement attendu d'une saisie de notes.

---

## 8. Traitements analytiques et performances (E6, E8)

### 8.1 Quatre traitements (E6)

| # | Traitement | Technique |
| --- | --- | --- |
| 1 | Taux de réussite et moyenne par UE (Q6) | `$unwind` x2, `$group`, `$round` |
| 2 | Moyenne, minimum, maximum par promotion (Q9) | `$group` avec `$avg/$min/$max` |
| 3 | Répartition par filière et mentions | `$facet` + `$bucket` |
| 4 | UE goulots d'etranglement (Q8) | échecs (MongoDB) x dépendants transitifs (Neo4j), jointure applicative |

Trois traitements de graphe s'y ajoutent : fermeture transitive des prérequis
(Q2), plus court chemin (Q4), comptage des dépendants directs et transitifs.

### 8.2 Mesures avant / après index (E8)

`scripts/bench.js` supprime l'index, explique la requête trois fois (médiane),
recree l'index et recommence :

```bash
docker compose exec api npm run bench
```

Mesures relevees sur le jeu de reference (5 000 dossiers, 200 000 notes),
médiane de trois explications par état :

| Scénario | Plan avant | docs examines avant | Plan après | docs examines après |
| --- | --- | --- | --- | --- |
| Q5 : `moyenneGenerale < 10` triee | `COLLSCAN` + `SORT` (36 ms) | 5 000 | `IXSCAN` + `FETCH` + `LIMIT` (2 ms) | 50 |
| Dossiers contenant `UE-GL-401` | `COLLSCAN` + `LIMIT` (20 ms) | 295 | `IXSCAN` multikey + `FETCH` (1 ms) | 50 |

Détail du relevé : sur le premier scénario, 5 000 documents examines et
0 clé avant l'index, 50 documents et 50 clés après (**x100 sur les documents,
**36 ms -> 2 ms, soit x18 sur le temps d'exécution**). Sur le second, 295
documents examines avant contre 50 après (**x5,9**), 20 ms -> 1 ms. Le tri de
Q5 disparaît aussi du plan : l'index sur `moyenneGenerale` fournit l'ordre
demande, alors que sans lui MongoDB triait 5 000 documents en mémoire
(et auraient échoué au-dela de la limite de 100 Mo de tri en mémoire).
Le second scénario est volontairement un index multikey peu selectif :
l'index ne reduit les documents examines que d'un facteur 5,9, ce qui illustre
la difference entre un index selectif et un index de tableau imbrique. Durée
totale du banc : 10,9 s (suppression, mesures, recreation des index).

### 8.3 Lecture des résultats

- Un `COLLSCAN` examine tous les documents : le coût croit avec la collection.
- Un `IXSCAN` suivi d'un `FETCH` n'examine que la plage d'index : le coût croit
  avec le nombre de résultats.
- Sur les notes imbriquees, l'index multikey est indispensable pour Q3/Q7
  côté documentaire, mais c'est le graphe qui porte la veritable logique de
  parcours : le bon outil au bon endroit.

---

## 9. Guide de reproduction (E12)

### 9.1 Prérequis

Git et Docker (Desktop avec Compose v2). Rien d'autre : l'API est construite
dans une image, les bases sont des images officielles.

### 9.2 Commandes (4)

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec api npm run seed
bash scripts/demo.sh
```

### 9.3 Résultats attendus

| Étape | Sortie attendue |
| --- | --- |
| `up -d` | 6 conteneurs, `mongo-init` termine avec « termine » |
| `seed` | `5000` dossiers, `200000` notes, `200000` relations `A_SUIVI`, duree affichee |
| `demo.sh` | Q1..Q10 avec `[HTTP 200]`, Q7 `200` ou `403` selon l'étudiant, E5 `200` + `409` |
| `npm test` | `27 pass`, `6 skip` (intégration desactivee) |
| `npm run test:integration` | Q1, Q2, Q3, Q7, E5, 401 en `pass` |

### 9.4 Expériences

```bash
docker compose exec api npm run bench          # E8
docker compose exec api node scripts/panne.js --w=1 --duration=90   # E4
docker compose exec api npm run concurrence    # E5
docker compose exec api node scripts/cycle.js --add                 # F4
```

### 9.5 Checklist de validation

| Vérification | Commande | Résultat attendu |
| --- | --- | --- |
| Conteneurs sains | `docker compose ps` | 5 services `running`, `mongo-init` `exited (0)` |
| Jeu de répliques | `rs.status()` | 1 `PRIMARY`, 2 `SECONDARY` |
| Deux bases joignables | `curl /api/health` | `{"status":"ok","checks":{"mongo":true,"neo4j":true}}` |
| Volumetrie | `db.students.countDocuments()` | `5000` |
| Graphe | `MATCH (u:UE) RETURN count(u)` | `300` |
| Requêtes | `bash scripts/demo.sh` | `[HTTP 200]` pour Q1..Q10 (Q7 peut être `403`, c'est un résultat valide) |
| Concurrence | `npm run concurrence` | une écriture acceptee, l'autre rejetée |
| Tests unitaires | `npm test` | `27 pass`, `6 skip` |
| Tests d'intégration | `npm run test:integration` | tous les tests actifs en `pass` |
| Maquette valide | `GET /api/maquette/cycles` | `"cyclesDetectes": 0` |

### 9.6 Vérification de la distribution

```bash
docker compose exec mongo1 mongosh -u parcoursue -p changdev-only \
  --authenticationDatabase admin --eval 'rs.status().members.map(m => m.name + " " + m.stateStr)'
```

*(adapter le mot de passe à `.env`)*

---

## 10. Limites, difficultés et perspectives

### 10.1 Limites assumees

1. **Pas de transaction inter-bases.** Une saisie de note écrit MongoDB puis
   Neo4j ; une panne entre les deux laisse le graphe en retard. Solutions
   possibles : outbox + change streams, ou rejeu idempotent.
2. **Neo4j non distribue.** Community Edition ne propose pas de cluster ; E3
   porte donc sur MongoDB, comme l'énoncé l'autorise.
3. **Droits simplifiés.** Un seul utilisateur MongoDB et une cle d'API
   partagee ; une version production utiliserait des roles par acteur et des
   jetons signes.
4. **Champs dérivés.** `moyenneGenerale` et `creditsValides` sont maintenus
   applicativement ; une modification directe en base les désynchroniserait
   (le seed les recalcule).
5. **Mesures locales.** Les chiffres de panne et d'index dépendent du poste
   (CPU, disque, Docker Desktop) : le protocole est reproductible, pas les
   valeurs absolues.

### 10.2 Difficultés rencontrees

- **Permissions du keyfile sous Windows.** Un fichier d'hote monte dans le
  conteneur n'a pas les droits 400 attendus par `mongod`. Solution : un
  conteneur `keyfile` généré le fichier dans un volume nommé avec les bons
  droits.
- **Ordre d'initialisation.** `rs.initiate()` doit être suivi de l'élection
  avant la creation de l'utilisateur ; le script attend `isWritablePrimary`.
- **Validation stricte et types BSON.** Les nombres entiers JavaScript peuvent
  être stockes en `int` ou `double` : le validateur accepte les deux pour
  eviter des rejets au chargement.
- **Chargement du graphe.** 200 000 relations sont lentes à inserer une à une :
  `UNWIND` par lots de 5 000 divise le temps par un ordre de grandeur.

### 10.3 Perspectives

- Synchronisation continue MongoDB -> Neo4j par change streams (sujet P10).
- Simulateur « et si je valide cette UE ? » (extension prévue par la fiche) :
  rejeu du parcours avec une note hypothetique.
- Contrainte applicative de DAG à l'écriture de la maquette (refus d'une arete
  qui creerait un cycle), en plus de la détection.
- Interface web de consultation (facultative dans l'énoncé).

---

## 11. Bibliographie

1. HASSANA DAOUDA, D. (2026). *IFT533 - Bases de données non structurees
   (NoSQL) : cours complet*. IUT, Université de Ngaoundere.
2. HASSANA DAOUDA, D. (2026). *Projets de TP 2026-2027*. IUT, Université de
   Ngaoundere.
3. MongoDB Inc. (2026). *MongoDB Manual : réplication, read/write concern,
   aggregation pipeline, JSON schéma validation*. <https://www.mongodb.com/docs/manual/>
4. Neo4j Inc. (2026). *Neo4j Cypher Manual : variable-length patterns,
   shortestPath, APOC core*. <https://neo4j.com/docs/cypher-manual/current/>
5. Kleppmann, M. (2017). *Designing Data-Intensive Applications*. O'Reilly.
6. Abadi, D. (2012). Consistency tradeoffs in modern distributed database
   system design : CAP is only part of the story. *Computer*, 45(2), 37-42.
7. Bailis, P., & Ghodsi, A. (2013). Eventual consistency today : limitations,
   extensions, and beyond. *Communications of the ACM*, 56(5), 55-63.
8. Sadalage, P. J., & Fowler, M. (2012). *NoSQL Distilled*. Addison-Wesley.

---

## 12. Annexes

### A. Arborescence du dépôt

Voir `README.md` section 9.

### B. Catalogue des endpoints

| Methode | Chemin | Requête | Réponse principale |
| --- | --- | --- | --- |
| GET | `/` | documentation | liste des endpoints |
| GET | `/health` | sante du conteneur | `{status, uptime}` |
| GET | `/api/health` | sante des bases | `{status, checks}` |
| GET | `/api/students` | listes / Q5 | `{total, resultats[]}` |
| GET | `/api/students/:m/releve` | Q1 | document + moyennes semestrielles |
| GET | `/api/students/:m/parcours/:code` | Q4 | chemins les plus courts |
| GET | `/api/ues` | fiche maquette | liste filtree des UE |
| GET | `/api/ues/:code/prerequis` | Q2 | `{ue, directs[], indirects[]}` |
| GET | `/api/ues/:code/etudiants-bloques` | Q3 | étudiants et UE manquantes |
| POST | `/api/inscriptions/verifier` | Q7 | `{autorise, prerequis[], manquants[]}` |
| GET | `/api/notes/:m/:code` | lecture | `{note, valide, version}` |
| POST | `/api/notes` | E5 | `200` accepte / `409` conflit |
| GET | `/api/analytics/reussite-ue` | Q6 | taux et moyennes par UE |
| GET | `/api/analytics/goulots` | Q8 | UE classees par score |
| GET | `/api/analytics/moyennes-promotions` | Q9 | moyenne par promotion |
| GET | `/api/analytics/filieres` | analyse | filières et mentions |
| GET | `/api/maquette/cycles` | Q10 | cycles détectés |
| GET | `/api/maquette/stats` | diagnostic | volumetrie du graphe |

Codes d'erreur : `400` requête invalide (champs manquants, note hors 0-20),
`401` cle d'API absente ou invalide, `403` prérequis non satisfaits,
`404` étudiant ou UE inconnus, `409` conflit de version.

### C. Requêtes Cypher de référence

```cypher
// Q2 - prerequis indirects (fermeture transitive, distance minimale)
MATCH chemin = (x:UE)-[:PREREQUIS_DE*1..10]->(u:UE {code: $code})
WITH x, min(length(chemin)) AS distance
RETURN x.code AS code, x.intitule AS intitule, distance
ORDER BY distance, code;

// Q3 - etudiants bloques (chemin inverse + attribut de relation)
MATCH (u:UE {code: $code})<-[:PREREQUIS_DE*1..8]-(p:UE)<-[s:A_SUIVI]-(e:Etudiant)
WHERE s.valide = false
WITH e, collect(DISTINCT p.code) AS manquantes
RETURN e.matricule AS matricule, manquantes, size(manquantes) AS nombre
ORDER BY nombre DESC LIMIT $limit;

// Q4 - plus court chemin depuis une UE deja validee
MATCH (e:Etudiant {matricule: $matricule})-[:A_SUIVI {valide: true}]->(depart:UE)
MATCH chemin = shortestPath((depart)-[:PREREQUIS_DE*1..8]->(cible:UE {code: $code}))
RETURN depart.code AS depuis, [n IN nodes(chemin) | n.code] AS parcours,
       length(chemin) AS etapes
ORDER BY etapes, depuis LIMIT 5;

// Q8 - dependants directs et transitifs d'une UE
MATCH (u:UE)
OPTIONAL MATCH (u)<-[:PREREQUIS_DE]-(direct:UE)
WITH u, count(DISTINCT direct) AS directs
OPTIONAL MATCH (u)<-[:PREREQUIS_DE*1..6]-(transitif:UE)
RETURN u.code AS code, directs, count(DISTINCT transitif) AS dependants;
```

### D. Relevé de validation de bout en bout

Une execution complète du projet a été realisée le 5 decembre 2026 sur un
portable Windows 11 (8 Go de RAM, 4 cœurs), Docker Desktop, image `mongo:4.4`
(le processeur de la machine n'a pas AVX, voir section 11 du README), Neo4j
5.26 et trois nœuds MongoDB sur le même hôte.

| Étape | Commande | Résultat observé |
| --- | --- | --- |
| Démarrage | `docker compose up -d --build` | 5 services, `mongo1/2/3` healthy, `api` healthy, `/api/health` -> `{"status":"ok","checks":{"mongo":true,"neo4j":true}}` |
| Chargement | `docker compose exec api npm run seed` | 5 000 dossiers, 200 000 notes, 200 000 relations `A_SUIVI`, **513,8 s** |
| Démonstration | `bash scripts/demo.sh` | Q1 a Q10 repondent `200` (Q7 renvoie `403` : prerequis manquants, comportement attendu) ; E5 produit un `200` et un `409` |
| Tests unitaires | `docker compose exec api npm test` | **27 réussis, 6 ignores, 0 échec** |
| Tests d'intégration | `docker compose exec api npm run test:integration` | **33 réussis, 0 échec** |
| Index | `docker compose exec api npm run bench` | S1 : 5 000 -> 50 documents, 36 -> 2 ms ; S2 : 295 -> 50 documents, 20 -> 1 ms (banc complet 10,9 s) |
| Panne `w: 1` | `node scripts/panne.js --w=1 --duration=120` + `docker compose stop mongo1` | 1 383 écritures acquittees, 0 en erreur, 0 perdue, 28,9 ms de moyenne, primaires `mongo1` -> `mongo2` |
| Panne `w: majority` | `node scripts/panne.js --w=majority --duration=120` + `docker compose stop mongo1` | 1 470 écritures acquittees, 0 en erreur, 0 perdue, 30,6 ms de moyenne, primaires `mongo1` -> `mongo2` |
| Panne `w: 1` sans rejeu | `node scripts/panne.js --w=1 --retryWrites=false --duration=70` + `docker compose stop mongo2 mongo3` puis `docker compose kill mongo1` | 569 écritures acquittees, 197 en erreur, **128 perdues** (441 retrouvées sur `mongo2`), 27 860 ms d'indisponibilite, primaires `mongo1` -> `mongo2` |
| Concurrence | `node scripts/concurrence.js` | mise à jour perdue sans contrôle ; `matched=0` puis `409` avec verrouillage ; deux `POST /api/notes` simultanes -> `200` et `409` |
| Cycles | `node scripts/cycle.js --add`, puis `--remove` | 6 cycles detectes (le cycle de longueur 6 apparait sous 6 rotations) ; apres retrait : 0 cycle, maquette valide |
| Volumetrie du graphe | `GET /api/maquette/stats` | 5 000 étudiants, 300 UE, 378 prérequis, 200 000 relations `A_SUIVI` |

Extrait brut de la fin du test de panne (`w: majority`) :

```text
---------------- RESULTATS ----------------
writeConcern            : w="majority"
ecritures acquittees    : 1470
ecritures en erreur     : 0
documents en base       : 1470
ecritures perdues       : 0
indisponibilite percue  : 0 ms
latence moyenne ecrite  : 30.6 ms
primaires observes      : mongo1:27017 -> mongo2:27017
-------------------------------------------
```

Extrait de la variante perte (`w: 1`, `retryWrites=false`), puis vérification
sur le nouveau primaire :

```text
---------------- RESULTATS ----------------
writeConcern            : w=1
retryWrites             : false
tag                     : perte-w1b
ecritures acquittees    : 569
ecritures en erreur     : 197
documents en base       : primaire indisponible
ecritures perdues       : a verifier apres bascule
indisponibilite percue  : 27860 ms
latence moyenne ecrite  : 28.5 ms
primaires observes      : mongo1:27017
-------------------------------------------
Verification du tag perte-w1b
primaire courant        : mongo2:27017
documents en base       : 441
ecritures acquittees    : 569
ecritures perdues       : 128
```

Chaque script imprime un bloc `--- RESULTATS ---` de format stable : deux
executions sur deux machines se comparent sans retraitement.

### E. Modèle détaillé

Voir `docs/modele/modele.md` (schémas Mermaid du document et du graphe) et
`docs/modele/modele.md#2-modele-documentaire-mongodb` pour les index.
