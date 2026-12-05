# data/ - generateur de donnees

Aucun jeu de donnees volumineux n'est versionne (regles du depot : pas de
fichier de plus de 10 Mo). Le jeu est **regenere** a partir d'une graine fixe.

- Generateur : `src/domain/dataset.js` (PRNG `mulberry32`, graine `SEED`, defaut `20260709`)
- Chargement : `src/seed/run.js` (MongoDB + Neo4j)
- Export NDJSON pour inspection : `node src/seed/run.js --export` ecrit dans `data/generated/`

Volume produit par defaut :

| Entite | Quantite |
| --- | --- |
| Etudiants | 5 000 |
| UE (maquette) | 300 (6 filieres x 50, S1 a S6) |
| Notes | 200 000 (5 000 x 5 semestres x 8 UE) |
| Relations `PREREQUIS_DE` | 1 a 2 par UE de S2 a S6 |
| Relations `A_SUIVI` | 200 000 (ou ~110 000 avec `--graph=passed`) |

Deux executions avec la meme graine produisent des documents identiques
(verifie par `tests/dataset.test.js`).

```bash
node src/seed/run.js --seed=20260709 --students=5000
```
