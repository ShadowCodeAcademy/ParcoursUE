import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { prerequisiteStatus } from "../services/graph.js";
import { logAudit } from "../services/students.js";

const router = Router();

/**
 * F3 / Q7 : controle d'inscription.
 * POST { "matricule": "...", "code": "UE-GL-401" }
 */
router.post(
  "/verifier",
  asyncHandler(async (req, res) => {
    const { matricule, code } = req.body || {};
    if (!matricule || !code) {
      return res.status(400).json({ error: "Champs 'matricule' et 'code' requis" });
    }

    const status = await prerequisiteStatus(matricule, code);
    if (!status) return res.status(404).json({ error: `UE ${code} inconnue de la maquette` });

    await logAudit({ action: "inscription.verifiee", matricule, code, autorise: status.autorise });

    return res.status(status.autorise ? 200 : 403).json({
      requete: "Q7 - controle d'inscription",
      matricule,
      ue: status.ue,
      autorise: status.autorise,
      prerequis: status.prerequis,
      manquants: status.manquants,
      message: status.autorise
        ? "Prerequis satisfaits : inscription autorisee"
        : `Inscription refusee : ${status.manquants.length} prerequis non valide(s)`,
    });
  }),
);

export default router;
