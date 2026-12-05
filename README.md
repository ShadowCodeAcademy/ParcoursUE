# P09 - ParcoursUE : scolarité et prérequis

**IFT533 - Bases de données non structurees (NoSQL)** - Licence 3 Génie Logiciel - IUT, Université de Ngaoundere
Année académique 2026-2027 - Sujet **P09** (« ParcoursUE : scolarité et prérequis »)

> Suivi de la scolarité d'un établissement fictif : dossiers et notes dans
> **MongoDB**, maquette et graphe de prérequis dans **Neo4j**, contrôle
> d'inscription, détection des cycles de maquette et analyse des goulots
> d'etranglement.

| | |
| --- | --- |
| Bases | **MongoDB 8.0** (principale, jeu de répliques `rs0` à 3 nœuds) + **Neo4j 5** (maquette, prérequis, parcours) |
| Notion mise en avant | Graphe de prérequis, détection de cycles |
| Volume généré | 5 000 étudiants, 300 UE, 200 000 notes |
| API | Node.js 22 / Express, REST documentée (voir plus bas) |
| Auteurs | LISSOUBO SOBSOUKA Anicet, MAICHE KEMGANG KONNY |

---

## 1. Demarrage en 4 commandes (E12)

Prérequis : **Git** et **Docker** (Docker Desktop avec Compose v2). Rien d'autre.

```bash
git clone <url-du-depot> ift533-2026-p09-parcoursue && cd ift533-2026-p09-parcoursue
cp .env.example .env                       # 1. configuration (mots de passe de developpement)
docker compose up -d --build               # 2. MongoDB x3 + Neo4j + API
docker compose exec api npm run seed       # 3. generation deterministe des donnees (~9 min)
bash scripts/demo.sh                       # 4. demonstration des requetes Q1 a Q10
```

`scripts/up.sh` fait les étapes 1 et 2 puis attend que l'API reponde :

```bash
./scripts/up.sh
```

Résultat attendu : `[seed] dossiers MongoDB : 5000`, `notes : 200000`,
`relations A_SUIVI Neo4j : 200000`, puis la démonstration affiche chaque
requête avec son code HTTP (mesure réelle sur un poste 8 Go : 513,8 s de seed,
dont l'essentiel dans les 200 000 relations Neo4j).

Si les ports par defaut sont déjà pris (autre projet Docker), surchargez-les
dans `.env` : `MONGO1_PORT`, `MONGO2_PORT`, `MONGO3_PORT`, `NEO4J_HTTP_PORT`,
`NEO4J_BOLT_PORT`, `API_HOST_PORT`. L'API et `scripts/demo.sh` lisent `.env`,
la demonstration fonctionne donc aussi bien depuis l'hote que dans le conteneur.

Points d'entree :

| Service | URL |
| --- | --- |
| API REST | <http://localhost:3000> (`/` liste les endpoints) |
| Neo4j Browser | <http://localhost:7474> (`neo4j` / mot de passe de `.env`) |
| MongoDB 1/2/3 | `localhost:27017`, `localhost:27018`, `localhost:27019` |

Vérification rapide :

```bash
curl -s http://localhost:3000/api/health
docker compose exec mongo1 mongosh -u parcoursue -p changeme-dev-only --authenticationDatabase admin \
  --eval 'rs.status().members.map(m => m.name + " : " + m.stateStr)'
./scripts/rs-status.sh          # equivalent, compatible mongosh et mongo 4.4
```

---

## 2. Les 8+ requêtes métier (E2)

La fiche du sujet impose Q1 à Q5 ; le binome les complète à dix pour couvrir
le modèle et l'analytique. Chaque requête est disponible par l'API et par un
script de démonstration.

| Code | Requête | Base | Endpoint |
| --- | --- | --- | --- |
| Q1 | Relevé de notes d'un étudiant (notes par semestre) | MongoDB | `GET /api/students/:matricule/releve` |
| Q2 | Prérequis directs et indirects d'une UE | Neo4j | `GET /api/ues/:code/prerequis` |
| Q3 | Étudiants bloqués par une UE (prérequis échoué) | Neo4j | `GET /api/ues/:code/etudiants-bloques` |
| Q4 | Parcours le plus court vers une UE de fin de cycle | Neo4j | `GET /api/students/:matricule/parcours/:code` |
| Q5 | Étudiants à moyenne inférieure à 10 | MongoDB | `GET /api/students?moyenneMax=10` |
| Q6 | Taux de réussite et moyenne par UE | MongoDB (agrégation) | `GET /api/analytics/reussite-ue` |
| Q7 | Contrôle d'inscription : prérequis manquants | Neo4j + audit MongoDB | `POST /api/inscriptions/verifier` |
| Q8 | UE goulots d'etranglement (échecs x dépendants) | MongoDB + Neo4j | `GET /api/analytics/goulots` |
| Q9 | Moyenne et effectif par promotion | MongoDB (agrégation) | `GET /api/analytics/moyennes-promotions` |
| Q10 | Détection des cycles de prérequis (maquette) | Neo4j (APOC / DFS) | `GET /api/maquette/cycles` |

Répartition par filière et mentions : `GET /api/analytics/filieres`.
Fiches et listes : `GET /api/ues?filiere=GL&semestre=S6`, `GET /api/ues/:code`,
`GET /api/students?filiere=GL&promotion=2023&q=nana`.

### Exemples

```bash
# Q1
curl -s http://localhost:3000/api/students/ETU210001/releve

# Q2 - prerequis indirects d'une UE de S6
curl -s http://localhost:3000/api/ues/UE-GL-601/prerequis

# Q7 - controle d'inscription (403 si prerequis manquant)
curl -s -X POST http://localhost:3000/api/inscriptions/verifier \
  -H 'content-type: application/json' \
  -d '{"matricule":"ETU210001","code":"UE-GL-601"}'

# E5 - saisie de note avec verrouillage optimiste
curl -s -X POST http://localhost:3000/api/notes \
  -H 'content-type: application/json' -H 'x-api-key: dev-api-key' \
  -d '{"matricule":"ETU210001","code":"UE-GL-101","note":14,"version":1}'
```

---

## 3. Modèle de données (E2)

Schémas complets et justification : [`docs/modele/modele.md`](docs/modele/modele.md).

### MongoDB - collection `students`

Un **document par étudiant**, notes **imbriquees et regroupees par semestre**
(F1). Le regroupement par semestre borne la croissance du document et sert
directement Q1 et Q6.

```json
{
  "matricule": "ETU210001",
  "nom": "Lisboubo", "prenom": "Anicet", "filiere": "GL",
  "promotion": "2021", "niveau": 3, "version": 1,
  "moyenneGenerale": 12.27, "creditsValides": 96,
  "semestres": [
    { "code": "S1", "annee": "2021-2022",
      "ues": [
        { "code": "UE-GL-101", "intitule": "...", "credits": 6,
          "note": 13.2, "valide": true,
          "evaluations": [{ "type": "CC", "note": 14, "coef": 0.4 },
                          { "type": "TP", "note": 12, "coef": 0.2 },
                          { "type": "Examen", "note": 13, "coef": 0.4 }],
          "saisiPar": "ENS-042", "saisieLe": "2022-06-12T00:00:00.000Z" } ] } ]
}
```

- Validateur `$jsonSchema` strict (types, bornes 0-20, semestres autorisés).
- `version` : compteur du **verrouillage optimiste** (E5).
- Index : `matricule` (unique), `filiere+promotion`, `moyenneGenerale`,
  `semestres.ues.code` (multikey), `nom+prenom`.

### Neo4j - maquette et parcours

```cypher
(:Filiere)-[:PROPOSE]->(:UE)
(:UE)-[:PREREQUIS_DE]->(:UE)                 // (a) prerequis de (b)
(:Etudiant)-[:A_SUIVI {note, valide}]->(:UE)
```

Contraintes d'unicite : `UE.code`, `Etudiant.matricule`, `Filiere.code`.

**Pourquoi deux bases ?** Un document Mongo est excellent pour lire un
dossier complet et calculer des moyennes, mais une fermeture transitive de
prérequis, un plus court chemin ou une détection de cycle y sont coûteux
(`$graphLookup` existe mais reste limité et peu lisible). Le graphe répond à
Q2/Q3/Q4/Q10 en quelques millisecondes, avec un modèle explicite.

---

## 4. Distribution et cohérence (E3, E4)

- **Jeu de répliques `rs0` à 3 nœuds** (`mongo1`, `mongo2`, `mongo3`), keyfile
  interne, primaire `mongo1` (priorite 2).
- Neo4j Community Edition ne se distribue pas : conformement à l'énoncé, E3
  porte sur MongoDB.
- Écriture de l'API en `w: "majority"` ; lecture des relevés possible sur un
  secondaire (`readPreference`, voir `docs/rapport/rapport.md` §8).

### Expérience de panne (E4)

```bash
# terminal 1 : mesure en continu
docker compose exec api node scripts/panne.js --w=1 --duration=90
# terminal 2 : le script affiche le primaire, puis
docker compose stop mongo1          # ou le noeud indique
docker compose start mongo1
```

Refaire avec `--w=majority`. Le script rapporte les écritures acquittees, les
écritures en erreur, la duree d'indisponibilite percue, les écritures perdues
et le primaire avant/après élection.

Mesures obtenues (120 s d'écriture, intervalle 50 ms, arrêt de `mongo1` après
30 s) : `w: 1` -> 1 383 écritures acquittees, 28,9 ms de latence moyenne,
`mongo1` puis `mongo2` primaire ; `w: "majority"` -> 1 470 écritures, 30,6 ms,
même bascule. Aucune écriture perdue dans les deux cas : le pilote rejoue
l'écriture sur le nouveau primaire (`retryWrites`), ce qui masque la fenêtre de
perte. Interpretation détaillée et limites dans `docs/rapport/rapport.md` §7.

#### Variante : écritures réellement perdues en `w: 1`

Même expérience sans rejeu et sans réplique disponible au moment de l'accusé
de réception :

```bash
# terminal 1 : écriture w:1 sans rejeu, en connexion directe sur le primaire
docker compose exec api node scripts/panne.js --w=1 --retryWrites=false --duration=70
# terminal 2 : couper la réplication pendant l'écriture
docker compose stop mongo2 mongo3
# dès la première erreur "not primary" : mort brutale du primaire
docker compose kill mongo1
docker compose start mongo2 mongo3
# terminal 1 : comptage sur le nouveau primaire
docker compose exec api node scripts/panne.js --verify=<tag> --expected=<acquittées>
```

La connexion est directe car les noms des conteneurs arretés ne sont plus
résolus par le DNS de Docker ; c'est le `--tag` affiché par la passe d'écriture
qu'il faut passer à `--verify` avec le nombre d'écritures acquittées.

Mesure obtenue : **569 écritures acquittées, 197 en erreur, 128 perdues**
(441 retrouvées sur `mongo2` après élection), 27 860 ms d'indisponibilité,
`mongo1` -> `mongo2`. Au retour de `mongo1`, le comptage reste à 441 : les
128 écritures non répliquées ont été annulées par le rollback.

---

## 5. Concurrence et versions (E5)

```bash
docker compose exec api node scripts/concurrence.js
```

1. **Sans contrôle** : deux enseignants lisent la même version, ecrivent tous
   les deux -> mise à jour perdue.
2. **Verrouillage optimiste** : `updateOne({matricule, version, "semestres.ues.code"})`
   avec `$inc: {version: 1}`. La seconde écriture ne correspond plus au filtre
   -> `matchedCount = 0` -> **HTTP 409**.
3. **Via l'API** : deux `POST /api/notes` simultanes avec la même version
   renvoient `200` puis `409`.

Test automatise : `tests/api.integration.test.js` (vérifie `[200, 409]`).

---

## 6. Traitements analytiques et performances (E6, E8)

```bash
docker compose exec api npm run bench
```

`scripts/bench.js` supprime puis recree chaque index et compare
`docsExamined` / `keysExamined` / temps d'exécution (`explain("executionStats")`)
pour :

1. Q5 (étudiants sous la moyenne) - index `moyenneGenerale` : `COLLSCAN` -> `IXSCAN` ;
2. dossiers contenant une UE donnée - index multikey `semestres.ues.code`.

Analytique (E6) : 4 pipelines d'agrégation MongoDB (`$unwind`, `$group`,
`$bucket`, `$facet`, `$round`) et 3 traitements de graphe (fermeture
transitive, `shortestPath`, dépendants transitifs), plus la jointure
applicative Q8 (échecs côté Mongo x dépendants côté Neo4j).

---

## 7. API REST (E9) et authentification (E11)

- JSON, codes HTTP explicites (200/400/401/403/404/409), erreurs `{ error, details? }`.
- `GET /` liste tous les endpoints ; `GET /api/health` vérifie les deux bases.
- **Écritures** : en-tete `x-api-key` (valeur `API_KEY` de `.env`), refus 401 sinon.
- **Bases** : MongoDB avec `--keyFile` + utilisateur `root` créé à
  l'initialisation ; Neo4j avec `NEO4J_AUTH`. Aucun secret dans le dépôt :
  `.env` est ignore, `.env.example` est versionne.

### Interface web

**http://localhost:3000/ui**

Page statique (`src/public/`) servie par l'API elle-meme : aucun build, aucune
bibliotheque, aucun serveur supplementaire. Quatre vues :

| Vue | Contenu | Routes utilisees |
| --- | --- | --- |
| Vue d'ensemble | volumetrie du graphe, moyennes par promotion, filieres, cycles | `/api/maquette/stats`, `/api/maquette/cycles`, `/api/analytics/moyennes-promotions`, `/api/analytics/filieres` |
| Etudiants | releve complet par matricule, liste des etudiants sous la moyenne | `/api/students/:matricule/releve`, `/api/students?moyenneMax=` |
| UE et prerequis | fiche, prerequis directs et indirects, etudiants bloques | `/api/ues/:code`, `/api/ues/:code/prerequis`, `/api/ues/:code/etudiants-bloques` |
| Reussite | taux de reussite par UE, UE goulots | `/api/analytics/reussite-ue`, `/api/analytics/goulots` |

L'interface ne fait que des lectures : la saisie de note (E5) reste une route
protegee par `x-api-key`, volontairement non exposee dans la page.

### Deploiement sur Vercel

Une copie statique de l'interface est fournie dans le dossier `web/`
(`web/README.md`). Elle pointe vers l'API backend via la variable
d'environnement `API_BASE_URL` et se deploie sur Vercel sans toucher au
backend Docker. Le backend doit etre expose publiquement (URL HTTPS) et
autoriser l'origine Vercel via `CORS_ORIGIN` (voir `.env`).

---

## 8. Tests et démonstration (E10)

```bash
# tests unitaires (aucune base requise) : 27 tests
docker compose exec api npm test

# tests d'integration (bases + donnees chargees)
docker compose exec api npm run test:integration

# demonstration complete
docker compose exec api bash scripts/demo.sh
```

| Fichier | Contenu |
| --- | --- |
| `tests/notes.test.js` | moyennes ponderees, crédits, seuil de validation |
| `tests/prng.test.js` | reproductibilité du PRNG |
| `tests/dataset.test.js` | volumes, DAG de prérequis, cohérence des notes |
| `tests/cycles.test.js` | détection de cycles (DFS) |
| `tests/app.test.js` | sante de l'API, 404, 400, 401 (sans base) |
| `tests/api.integration.test.js` | Q1, Q2, Q3, Q7, E5, 401 |

---

## 9. Structure du dépôt

```
README.md                 installation, requetes, auteurs
docker-compose.yml        MongoDB x3 (rs0), Neo4j, API
Dockerfile                image de l'API
.env.example              variables attendues (aucun secret)
data/                     generateur : README + export NDJSON optionnel
src/
  app.js  server.js  config.js
  db/          mongo.js, neo4j.js, schema.js, schema-cli.js
  domain/      prng.js, notes.js, dataset.js, cycles.js
  services/    students.js, graph.js, grades.js, analytics.js
  routes/      students.js, ues.js, enrollment.js, grades.js, analytics.js
  middleware/  auth.js, errors.js
  seed/run.js  generateur + chargement MongoDB/Neo4j
  public/      index.html, app.css, app.js (interface web servie sur /ui)
web/                     interface statique deployable sur Vercel (web/README.md)
scripts/                   up.sh, demo.sh, bench.js, panne.js, concurrence.js, cycle.js
tests/                     tests unitaires et d'integration
docs/modele/               modele documentaire et graphe (Mermaid)
docs/rapport/              rapport.md, rapport.pdf (24 pages), rapport.docx + make_pdf/make_docx
docs/presentation/         presentation.md, presentation.pptx (18 diapositives) + make_pptx.py
```

---

## 10. Exigences du sujet - ou les trouver

| Code | Exigence | Implementation |
| --- | --- | --- |
| E1 | Justifier les bases vs relationnel | rapport §4, `docs/modele/modele.md` |
| E2 | 8 requêtes puis modèle | requêtes Q1-Q10 (ci-dessus), modèle ci-dessus |
| E3 | Base distribuée 3 nœuds | `docker-compose.yml`, `rs0` + keyfile |
| E4 | Expérience de panne + CAP/PACELC | `scripts/panne.js`, rapport §8 |
| E5 | Mises à jour concurrentes corrigees | `src/services/grades.js`, `scripts/concurrence.js` |
| E6 | 4 traitements analytiques | `src/services/analytics.js`, `src/services/graph.js` |
| E7 | Générateur reproductible, volume | `src/domain/dataset.js`, `src/seed/run.js` |
| E8 | 2 requêtes avant/après index | `scripts/bench.js` |
| E9 | API REST documentée | `src/app.js`, ce README |
| E10 | Tests + `scripts/demo.sh` | `tests/`, `scripts/demo.sh` |
| E11 | Authentification des bases | keyfile Mongo, `NEO4J_AUTH`, `.env` |
| E12 | 5 commandes maximum | section 1 (4 commandes) |

---

## 11. Depannage

| Symptome | Cause / solution |
| --- | --- |
| `Connexion MongoDB impossible` | les nœuds ne sont pas tous sains : `docker compose ps`, puis `docker compose logs mongo1`. Le jeu de répliques doit avoir un primaire. |
| `rs0` sans primaire après un arrêt | `docker compose start mongo1` (priorite la plus haute) puis attendre l'élection. |
| `E11000 duplicate key` au seed | le seed vide `students` au préalable ; vérifier les droits de l'utilisateur Mongo. |
| `Neo4j : The client is unauthorized` | `NEO4J_PASSWORD` de `.env` different du mot de passe initialisé : recreer le volume `neo4jdata` ou aligner `.env`. |
| `APOC indisponible` | la détection de cycles retombe automatiquement sur le DFS local ; vérifier `NEO4J_PLUGINS`. |
| Le seed est lent | normal : 200 000 relations `A_SUIVI` (~8 min sur un 4 cœurs) ; utiliser `--graph=passed` pour une démonstration rapide. |
| `MongoDB 5.0+ requires a CPU with AVX support` (exit 132) | processeur sans AVX : mettre `MONGO_IMAGE=mongo:4.4` dans `.env`. Le code et les scripts fonctionnent avec les deux versions. |
| `Bind for 0.0.0.0:27017 failed: port is already allocated` | ports déjà utilisés : surcharger `MONGO1_PORT`, `MONGO2_PORT`, `MONGO3_PORT`, `NEO4J_HTTP_PORT`, `NEO4J_BOLT_PORT`, `API_HOST_PORT` dans `.env`. |
| L'API ne repond pas encore (`Empty reply from server`) | Neo4j met 1 à 4 min à démarrer (première indexation) ; l'API reessaie 90 fois à 2 s d'intervalle puis redémarre. Attendre `curl /api/health` -> `{"status":"ok"}`. |
| Docker Desktop rame ou renvoie `500` | limites mémoire prévues pour une machine 8 Go (mongo 700 Mo, neo4j 1 Go, api 1 Go) ; arrêter les autres conteneurs avant `docker compose up`. |

---

## 12. Licence et données

Licence MIT (`LICENSE`). Toutes les données sont **fictives** et generees par
le script du dépôt : aucun étudiant réel, aucune donnée personnelle.
