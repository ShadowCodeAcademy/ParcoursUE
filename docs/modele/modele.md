# Modèle de données - ParcoursUE (P09)

Ce document justifié la modélisation à partir des requêtes (E2), décrit les
deux modèles (documentaire et graphe) et les choix de denormalisation.

---

## 1. Des requêtes vers le modèle

| Requête | Acces dominant | Consequence de modélisation |
| --- | --- | --- |
| Q1 relevé d'un étudiant | lecture d'un dossier complet | **imbrication** des notes dans le document étudiant |
| Q5 étudiants sous la moyenne | filtre sur une valeur calculée | champ dérivé `moyenneGenerale` maintenu à l'écriture + index |
| Q6 taux de réussite par UE | balayage par UE sur toutes les notes | notes dans un tableau `semestres[].ues[]` + index multikey |
| Q2 prérequis directs/indirects | parcours de profondeur variable | **graphe** `(:UE)-[:PREREQUIS_DE]->(:UE)` |
| Q3 étudiants bloqués | chemin inverse + attribut de relation | relation `(:Etudiant)-[:A_SUIVI {valide}]->(:UE)` |
| Q4 plus court chemin | algorithme de plus court chemin | graphe + `shortestPath` Cypher |
| Q7 contrôle d'inscription | 1 saut de graphe + etat de validation | relation portant `note` et `valide` |
| Q8 goulots | comptage d'échecs (Mongo) x dépendants (graphe) | jointure applicative assumeé |
| Q10 cycles | détection de cycles | graphe oriente, contrainte de DAG hors graphe applicatif |

Règle appliquee : **on imbrique ce qui est lu ensemble, on référence ce qui est
partage et de cardinalite non bornee, on met en graphe ce qui se parcourt.**

---

## 2. Modèle documentaire (MongoDB)

### 2.1 Collection `students` (5 000 documents)

```mermaid
erDiagram
    STUDENT ||--o{ SEMESTER : "semestres[]"
    SEMESTER ||--o{ UE_RESULT : "ues[]"
    UE_RESULT ||--o{ EVALUATION : "evaluations[]"
    STUDENT {
        string matricule PK
        string nom
        string prenom
        string filiere
        string promotion
        int niveau
        int version
        double moyenneGenerale
        int creditsValides
    }
    SEMESTER {
        string code "S1..S6"
        string annee
    }
    UE_RESULT {
        string code FK "UE.code"
        string intitule "denormalise"
        int credits "denormalise"
        double note
        bool valide
        string saisiPar
        string saisieLe
    }
    EVALUATION {
        string type "CC|TP|Examen"
        double note
        double coef
    }
```

Taille moyenne observee : 40 résultats d'UE par étudiant, soit environ 8 à 10 Ko
par document, très loin de la limite BSON de 16 Mo : l'imbrication est sûre.

### 2.2 Choix et justifications

| Choix | Raison | Alternative ecartee |
| --- | --- | --- |
| Un document par étudiant | Q1 lit tout le dossier en **une** requête, sans jointure | une collection `notes` + `$lookup` : 40 documents à reassembler |
| Regroupement **par semestre** (motif « bucket ») | borne la croissance, permet `semestres.$[s].ues.$[u]` cible et rend les moyennes par semestre naturelles | un tableau plat de 40 notes : pas de synthese semestrielle |
| `note`, `valide`, `credits` dénormalisés dans le résultat d'UE | évite de recalculer les coefficients à chaque lecture, sert Q3/Q6 | recalcul à chaque requête à partir de `evaluations` |
| `moyenneGenerale` et `creditsValides` dérivés | Q5 filtre et trie sans `$unwind` | calcul à la volee : incompatible avec un index |
| `version` entier | verrouillage optimiste (E5) | verrou pessimiste : indisponible sans transaction longue |
| `evaluations[]` conservees | tracabilite pédagogique (CC/TP/Examen) et recalcul possible | supprimer : perte d'information |
| Validateur `$jsonSchema` | intégrité au niveau du moteur, refus des notes hors 0-20 | validation applicative seule |

### 2.3 Index

| Index | Requête servie | Type |
| --- | --- | --- |
| `uniq_matricule` (unique) | Q1, Q7, E5 | arbre |
| `filiere_promotion` | listes par cohorte, Q9 | compose |
| `moyenne_generale` | Q5 (filtre + tri) | simple |
| `ue_code` sur `semestres.ues.code` | « qui a suivi l'UE X », vérification | **multikey** |
| `nom_prenom` | recherche par nom | compose |

Le champ calculé `moyenneGenerale` est une **denormalisation assumee** :
il est recalculé après chaque saisie de note (`refreshDerivedFields`). Sans
index, Q5 examine 5 000 documents ; avec l'index, il n'examine que la plage
concernee (mesures : `scripts/bench.js`).

---

## 3. Modèle graphe (Neo4j)

```mermaid
graph LR
    F[Filiere GL] -->|PROPOSE| U1[UE-GL-101]
    F -->|PROPOSE| U2[UE-GL-201]
    F -->|PROPOSE| U3[UE-GL-601]
    U1 -->|PREREQUIS_DE| U2
    U2 -->|PREREQUIS_DE| U3
    E[Etudiant ETU210001] -->|A_SUIVI note=13.2 valide=true| U1
    E -->|A_SUIVI note=8.4 valide=false| U2
```

| Element | Propriétés | Cardinalite |
| --- | --- | --- |
| `(:Filiere)` | `code`, `nom` | 6 |
| `(:UE)` | `code` (unique), `intitule`, `credits`, `semestre`, `filiere` | 300 |
| `(:Etudiant)` | `matricule` (unique), `nom`, `prenom`, `filiere`, `promotion` | 5 000 |
| `[:PROPOSE]` | - | 300 |
| `[:PREREQUIS_DE]` | - (option `injecte` pour la demo F4) | 300 à 600 |
| `[:A_SUIVI]` | `note`, `valide` | 200 000 |

### 3.1 Sens de la relation

`(a)-[:PREREQUIS_DE]->(b)` se lit **« à est prérequis de b »**. Ce sens rend
Q2 naturel (on remonte les prérequis de la cible) et Q3 lisible (chemin
inverse depuis l'UE convoitee vers les UE échouées).

### 3.2 Pourquoi le graphe et pas `$graphLookup` ?

`$graphLookup` fonctionnerait pour Q2, mais :

- Q4 exige un **plus court chemin** pondere par les sauts, que Cypher fournit
  avec `shortestPath` ;
- Q3 combine chemin inverse et **attribut de relation** (`valide`) : en
  documentaire il faudrait d'abord joindre les notes de chaque étudiant ;
- Q10 (cycles) est une propriété structurelle : `apoc.nodes.cycles` ou un DFS
  sur les aretes la détecte directement.

Le coût est une **double écriture** : la maquette vit dans Neo4j, les dossiers
dans MongoDB. Le générateur charge les deux (source unique : le générateur
déterministe). Une evolution industrielle utiliserait un « outbox » et des
change streams pour synchroniser `A_SUIVI` en continu.

---

## 4. Cohérence entre les deux bases

| Donnée | Autorite | Copie | Mode de mise à jour |
| --- | --- | --- | --- |
| Notes, moyennes | MongoDB | `A_SUIVI.note`, `A_SUIVI.valide` pour Q3/Q7 | écriture applicative (étape 2 d'une saisie) |
| Maquette (UE, prérequis) | Neo4j | - | seed / script `cycle.js` |
| Identite étudiant | MongoDB | nœud `Etudiant` (nom, filière, promotion) | seed |

Fenetre d'incohérence assumee : quelques millisecondes (écriture séquentielle),
documentée dans le rapport §8. Le choix est justifié par la lecture
« dossier » (MongoDB) qui reste prioritaire et par l'absence d'exigence
transactionnelle inter-bases dans le sujet.

---

## 5. Volumetrie et reproductibilité

| Entite | Volume | Graine |
| --- | --- | --- |
| Étudiants | 5 000 | `SEED=20260709` |
| UE | 300 (6 filières x 50) | maquette déterministe |
| Notes | 200 000 (5 000 x 5 semestres x 8 UE) | PRNG `mulberry32` |
| `PREREQUIS_DE` | 1 à 2 par UE de S2 à S6 | tirage déterministe |
| `A_SUIVI` | 200 000 | dérivé des notes |

La maquette générée est un **DAG par construction** (les prérequis pointent
toujours vers un semestre antérieur de la même filière), ce qui garantit la
validite du jeu de données ; F4 demontre la détection en injectant une arete
S6 -> S1 via `scripts/cycle.js --add`.
