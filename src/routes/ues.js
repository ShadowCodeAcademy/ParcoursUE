import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import {
  getUe,
  listUes,
  directPrerequisites,
  indirectPrerequisites,
  blockedStudents,
} from "../services/graph.js";

const router = Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { filiere, semestre, limit } = req.query;
    const resultats = await listUes({ filiere, semestre, limit });
    return res.json({ nombre: resultats.length, resultats });
  }),
);

router.get(
  "/:code",
  asyncHandler(async (req, res) => {
    const ue = await getUe(req.params.code);
    if (!ue) return res.status(404).json({ error: `UE ${req.params.code} inconnue` });
    return res.json(ue);
  }),
);

/** Q2 : prerequis directs et indirects d'une UE. */
router.get(
  "/:code/prerequis",
  asyncHandler(async (req, res) => {
    const ue = await getUe(req.params.code);
    if (!ue) return res.status(404).json({ error: `UE ${req.params.code} inconnue` });

    const [directs, indirects] = await Promise.all([
      directPrerequisites(req.params.code),
      indirectPrerequisites(req.params.code),
    ]);

    const codesDirects = new Set(directs.map((item) => item.code));
    return res.json({
      requete: "Q2 - prerequis directs et indirects",
      ue,
      directs,
      indirects: indirects.filter((item) => !codesDirects.has(item.code)),
      nombreIndirects: indirects.filter((item) => !codesDirects.has(item.code)).length,
    });
  }),
);

/** Q3 : etudiants bloques par une UE (prerequis echoue). */
router.get(
  "/:code/etudiants-bloques",
  asyncHandler(async (req, res) => {
    const result = await blockedStudents(req.params.code, req.query.limit);
    return res.json({ requete: "Q3 - etudiants bloques par une UE", ...result });
  }),
);

export default router;
