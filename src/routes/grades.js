import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireApiKey } from "../middleware/auth.js";
import { readGrade, recordGrade, validateGradePayload } from "../services/grades.js";

const router = Router();

/** Lecture d'une note et de sa version courante (prealable au verrouillage optimiste). */
router.get(
  "/:matricule/:code",
  asyncHandler(async (req, res) => {
    const result = await readGrade(req.params.matricule, req.params.code);
    return res.status(result.status).json(result.body);
  }),
);

/**
 * E5 : saisie de note protegee par verrouillage optimiste.
 * POST { "matricule", "code", "note", "version" } avec l'en-tete x-api-key.
 */
router.post(
  "/",
  requireApiKey,
  asyncHandler(async (req, res) => {
    const { errors, note, version } = validateGradePayload(req.body);
    if (errors.length > 0) return res.status(400).json({ error: "Requete invalide", details: errors });

    const auteur = req.get("x-enseignant") || req.body?.enseignant || "api";
    const result = await recordGrade({
      matricule: req.body.matricule,
      code: req.body.code,
      note,
      version,
      auteur,
    });
    return res.status(result.status).json(result.body);
  }),
);

export default router;
