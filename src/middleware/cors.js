/**
 * Middleware CORS minimaliste, sans dependance externe.
 *
 * Origines autorisees via la variable d'environnement CORS_ORIGIN :
 *   - "*" (defaut) : toutes les origines (lecture publique de l'API)
 *   - une URL : https://parcoursue.vercel.app
 *   - une liste separee par des virgules
 *
 * Les requetes preflight (OPTIONS) sont repondues immediatement.
 */
// Normalise une origine pour la comparaison : les navigateurs envoient
// scheme et hote en minuscules, sans slash final (ex. "https://x.vercel.app").
// La normalisation evite un echec silencieux si l'alias configure contient
// une majuscule ou un slash terminal.
function normaliser(origine) {
  return origine.trim().replace(/\/+$/, "").toLowerCase();
}

export function createCorsMiddleware(origins) {
  const configure = (origins || "*").trim();
  const toutesOrigines = configure === "*";
  const autorisees = new Set(configure.split(",").map(normaliser).filter(Boolean));

  function isAllowed(origin) {
    if (!origin) return true;
    if (toutesOrigines) return true;
    return autorisees.has(normaliser(origin));
  }

  return (req, res, next) => {
    const origin = req.get("origin");
    if (origin && isAllowed(origin)) {
      res.set("Access-Control-Allow-Origin", toutesOrigines ? "*" : origin);
    }
    // Vary sur toutes les reponses non generiques : un cache ou un proxy ne
    // doit pas servir la reponse d'une origine a une autre.
    if (!toutesOrigines) res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type, x-api-key, Authorization");
    res.set("Access-Control-Max-Age", "86400");

    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    next();
  };
}

export default createCorsMiddleware;
