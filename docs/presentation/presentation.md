# ParcoursUE - soutenance (18 diapositives)

**IFT533 - P09 - scolarité et prérequis**
LISSOUBO SOBSOUKA Anicet Maiche · KEMGANG KONNY
15 min d'expose + 5 min de démonstration + 10 min de questions.
Une idee par diapositive ; le fichier PowerPoint separe reprend ce plan.

---

## 1. ParcoursUE : suivre la scolarité et les prérequis

- Un établissement fictif : 5 000 étudiants, 300 UE, 200 000 notes.
- Trois objets : le dossier, la maquette, les règles d'inscription.
- Deux questions structurent tout le projet :
  - « quels prérequis manquent à cet étudiant ? »
  - « la maquette contient-elle un cycle ? »

*Notes orateur : poser le probleme métier en 30 secondes, sans technique.*

## 2. Le probleme : un dossier se lit, un parcours se traverse

- Dossier = un agregat lu en entier (relevé, moyennes).
- Prérequis = un graphe oriente de profondeur variable.
- Une seule base ferait un compromis : soit des jointures, soit des parcours
  coûteux.

## 3. Dix requêtes métier avant tout modèle

| # | Requête | Base |
| --- | --- | --- |
| Q1 | relevé d'un étudiant | MongoDB |
| Q2 | prérequis directs et indirects | Neo4j |
| Q3 | étudiants bloqués par une UE | Neo4j |
| Q4 | plus court chemin vers une UE de fin de cycle | Neo4j |
| Q5 | étudiants sous la moyenne | MongoDB |
| Q6 | taux de réussite par UE | agrégation |
| Q7 | contrôle d'inscription | Neo4j |
| Q8 | UE goulots | les deux |
| Q9 | moyennes par promotion | agrégation |
| Q10 | cycles de prérequis | Neo4j |

## 4. Choix des bases : documentaire + graphe

- **MongoDB** : dossier étudiant, notes imbriquees par semestre, champs
  dérivés indexes.
- **Neo4j** : maquette, prérequis, validations ; chemins et cycles natifs.
- Comparaison relationnelle : PostgreSQL ferait mieux l'atomicite
  inter-entites, moins bien les parcours de profondeur variable.

## 5. Modèle documentaire : un document par étudiant

```json
{ "matricule": "ETU210001", "filiere": "GL", "version": 1,
  "moyenneGenerale": 12.27,
  "semestres": [{ "code": "S1",
    "ues": [{ "code": "UE-GL-101", "note": 13.2, "valide": true,
              "evaluations": [{ "type": "CC", "coef": 0.4 }] }] }] }
```

- Imbrication par semestre = lecture complété en une requête.
- `version` : verrouillage optimiste ; `moyenneGenerale` : champ dérivé indexe.

## 6. Modèle graphe : quatre types de relations

```cypher
(:Filiere)-[:PROPOSE]->(:UE)
(:UE)-[:PREREQUIS_DE]->(:UE)
(:Etudiant)-[:A_SUIVI {note, valide}]->(:UE)
```

- Sens « à est prérequis de b » : Q2 remonte, Q3 descend.
- `A_SUIVI` porte l'etat de validation : pas de jointure vers MongoDB.

## 7. Architecture : trois nœuds Mongo, un graphe, une API

```mermaid
graph LR
  API[API Node.js] --> M1[(mongo1 primaire)]
  M1 <--> M2[(mongo2)]
  M1 <--> M3[(mongo3)]
  API --> N[(Neo4j 5)]
```

- `docker compose up` : keyfile, `rs.initiate()`, utilisateur root, Neo4j, API.
- Écritures API en `w: "majority"`.

## 8. Interface web : la même API dans le navigateur

- `GET /ui` : page statique servie par l'API, sans build ni dépendance.
- Quatre vues : vue d'ensemble, relevé, UE et prérequis, réussite.
- Lecture seule : la saisie de note reste protégée par `x-api-key`.

## 9. Distribution : ce que coûte la cohérence

- Expérience : écriture continue, arrêt du primaire, mesure de l'élection.
- `w: 1` : disponible, mais des écritures acquittees peuvent disparaitre.
- `w: majority` : les écritures acceptees survivent, au prix d'une latence.

*Notes orateur : montrer la sortie de `scripts/panne.js` (écritures perdues).*

## 10. Panne : ce que les chiffres disent

| Mesure | `w: 1` avec rejeu | `w: majority` | `w: 1` sans rejeu |
| --- | --- | --- | --- |
| Écritures acquittées | 1 383 | 1 470 | 569 |
| Écritures en erreur | 0 | 0 | 197 |
| **Écritures perdues** | 0 | 0 | **128** |
| Latence moyenne | 28,9 ms | 30,6 ms | 28,5 ms |

- Le rejeu masque la fenêtre de perte ; sans rejeu, 128 écritures sont perdues.
- `mongo1` revient et annule ces 128 ops au rollback (441 documents).

## 11. CAP et PACELC

- Pendant la panne (C/A) : MongoDB avec majorite = CP, refuse puis elit.
- Hors panne (P/L) : majorite = plus de latence, moins de perte.
- Choix du projet : `w: "majority"` pour les notes.

## 12. Concurrence : deux enseignants, une note

- Sans contrôle : lecture puis écriture -> mise à jour perdue.
- Version optimiste : `{ matricule, version }` + `$inc` -> la seconde écriture
  est refusee (`409`).
- Demo : deux `POST /api/notes` simultanes -> `200` puis `409`.

## 13. Graphe de prérequis : Q2 et Q4

```cypher
MATCH chemin = (x:UE)-[:PREREQUIS_DE*1..10]->(u:UE {code:$code})
WITH x, min(length(chemin)) AS distance RETURN x.code, distance
```

- Q4 : `shortestPath` depuis les UE déjà validees par l'étudiant.
- Résultat : progression minimale vers l'UE de fin de cycle.

## 14. Détection de cycles : F4

- `apoc.nodes.cycles` si APOC est charge.
- Repli : DFS sur les aretes extraites (teste unitairement).
- `scripts/cycle.js --add` injecte S6 -> S1, la détection le signale.

## 15. Analyses : réussite, promotions, goulots

- `$unwind` + `$group` sur les notes imbriquees (Q6, Q9).
- `$facet` + `$bucket` pour filières et mentions.
- Goulots (Q8) : taux d'échec MongoDB x dépendants transitifs Neo4j.

## 16. Performance : index avant / après

- Q5 : `COLLSCAN` 5 000 documents -> `IXSCAN` plage ciblee.
- Recherche par UE : index multikey `semestres.ues.code`.
- `scripts/bench.js` imprime `docsExamined`, `keysExamined`, millis.

## 17. Reproductibilité et qualite

- Graine fixe : 5 000 / 300 / 200 000, deux executions identiques.
- 27 tests unitaires sans base + 6 tests d'intégration.
- 4 commandes de l'hote à la démonstration (`scripts/demo.sh`).

## 18. Limites et perspectives

- Pas de transaction inter-bases -> outbox / change streams.
- Neo4j Community non distribue (E3 porte sur MongoDB).
- Perspectives : simulateur « et si je valide cette UE ? », contrainte de DAG,
  droits par utilisateur.

*Notes orateur : terminer sur la démonstration live (`scripts/demo.sh`) et
assumer les limites : c'est ce qui montre la maitrise du sujet.*
