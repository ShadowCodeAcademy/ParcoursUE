/** Enveloppe les handlers async pour propager les erreurs vers Express. */
export const asyncHandler = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

export function notFound(req, res) {
  res.status(404).json({ error: `Route inconnue : ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  const status = error.status || 500;
  console.error(`[api] ${req.method} ${req.originalUrl} -> ${status} :`, error.message);
  res.status(status).json({
    error: status === 500 ? "Erreur interne du serveur" : error.message,
    ...(process.env.NODE_ENV === "production" ? {} : { detail: error.message }),
  });
}
