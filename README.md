# ParcoursUE

**Bases :** MongoDB + Neo4j. **Accent :** graphe de prérequis, cycles.

**Contexte.** Un établissement fictif suit les notes de ses étudiants et doit vérifier qu'ils ont validé les prérequis d'une unité d'enseignement avant de s'y inscrire.

**Fonctionnalités.**

- **F1** Dossier étudiant dans MongoDB, notes regroupées par semestre.
- **F2** Maquette des UE et graphe des prérequis dans Neo4j.
- **F3** Contrôle d'inscription : prérequis manquants d'un étudiant pour une UE.
- **F4** Détection des cycles de prérequis (erreur de maquette).
- **F5** Relevé de notes et calcul de moyenne.

**Requêtes minimales.** Q1 relevé d'un étudiant ; Q2 prérequis directs et indirects d'une UE ; Q3 étudiants bloqués par une UE ; Q4 parcours le plus court vers une UE de fin de cycle ; Q5 étudiants à moyenne inférieure à 10.

**Distribution et cohérence.** Jeu de répliques à 3 nœuds ; lecture des relevés sur un secondaire et mesure du retard de réplication.

**Concurrence.** Deux enseignants saisissent la note d'une même UE : version optimiste et rejet de la seconde écriture.

**Analytique.** Taux de réussite par UE, moyenne par promotion, UE goulots d'étranglement (beaucoup d'échecs, beaucoup de dépendants).

**Volume.** 5 000 étudiants, 300 UE, 200 000 notes.

**Pour aller plus loin.** Simulateur « et si je valide cette UE ? ».
