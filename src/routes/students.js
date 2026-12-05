import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { getReleve, listStudents, listStudentsBelowAverage } from "../services/students.js";
import { shortestPathTo } from "../services/graph.js";

const router = Router();

/** Q5 : etudiants a moyenne inferieure a 10, ou liste filtree. */
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { moyenneMax, filiere, promotion, q, limit, skip } = req.query;
    if (moyenneMax !== undefined) {
      const result = await listStudentsBelowAverage(moyenneMax, limit);
      return res.json({ requete: "Q5 - etudiants sous la moyenne", ...result });
    }
    const result = await listStudents({ filiere, promotion, q, limit, skip });
    return res.json(result);
  }),
);

/** Q1 : releve de notes d'un etudiant (notes regroupees par semestre). */
router.get(
  "/:matricule/releve",
  asyncHandler(async (req, res) => {
    const releve = await getReleve(req.params.matricule);
    if (!releve) return res.status(404).json({ error: `Etudiant ${req.params.matricule} inconnu` });
    return res.json(releve);
  }),
);

/** Q4 : parcours le plus court vers une UE cible. */
router.get(
  "/:matricule/parcours/:code",
  asyncHandler(async (req, res) => {
    const resultats = await shortestPathTo(req.params.matricule, req.params.code, req.query.limit);
    return res.json({
      requete: "Q4 - parcours le plus court vers une UE de fin de cycle",
      matricule: req.params.matricule,
      cible: req.params.code,
      resultats,
    });
  }),
);

export default router;
