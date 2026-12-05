import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import {
  successRateByUe,
  averageByPromotion,
  distributionByFiliere,
  bottlenecks,
} from "../services/analytics.js";
import { findCycles, graphStats } from "../services/graph.js";

const analyticsRouter = Router();

/** Q6 : taux de reussite par UE. */
analyticsRouter.get(
  "/reussite-ue",
  asyncHandler(async (req, res) => {
    const resultats = await successRateByUe({ limit: req.query.limit });
    return res.json({ requete: "Q6 - taux de reussite par UE", nombre: resultats.length, resultats });
  }),
);

/** Q9 : moyenne par promotion. */
analyticsRouter.get(
  "/moyennes-promotions",
  asyncHandler(async (_req, res) => {
    res.json({ requete: "Q9 - moyenne par promotion", resultats: await averageByPromotion() });
  }),
);

analyticsRouter.get(
  "/filieres",
  asyncHandler(async (_req, res) => {
    res.json({ requete: "Repartition par filiere et mentions", ...(await distributionByFiliere()) });
  }),
);

/** Q8 : UE goulots d'etranglement (MongoDB + Neo4j). */
analyticsRouter.get(
  "/goulots",
  asyncHandler(async (req, res) => {
    res.json({
      requete: "Q8 - UE goulots d'etranglement",
      critere: { tauxReussiteMax: req.query.maxTaux || 0.65 },
      resultats: await bottlenecks({ maxTaux: req.query.maxTaux, limit: req.query.limit }),
    });
  }),
);

const maquetteRouter = Router();

/** F4 : detection des cycles de prerequis. */
maquetteRouter.get(
  "/cycles",
  asyncHandler(async (req, res) => {
    const cycles = await findCycles(req.query.limit);
    return res.json({
      requete: "Q10 - detection de cycles de prerequis",
      cyclesDetectes: cycles.length,
      valide: cycles.length === 0,
      cycles,
    });
  }),
);

maquetteRouter.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    res.json(await graphStats());
  }),
);

export { analyticsRouter, maquetteRouter };
