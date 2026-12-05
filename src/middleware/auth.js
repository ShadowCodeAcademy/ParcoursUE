import config from "../config.js";

/**
 * Authentification de l'API par cle partagee (E9/E11).
 * La cle vient de .env (API_KEY) et n'est jamais versionnee.
 */
export function requireApiKey(req, res, next) {
  const provided = req.get("x-api-key") || (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!provided || provided !== config.apiKey) {
    return res.status(401).json({
      error: "Cle d'API absente ou invalide : renseigner l'en-tete x-api-key",
    });
  }
  return next();
}

export default requireApiKey;
