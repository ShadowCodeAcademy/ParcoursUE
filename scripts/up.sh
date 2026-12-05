#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Demarrage complet : .env, conteneurs, attente de l'API.
#   ./scripts/up.sh
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[up] .env cree depuis .env.example (penser a changer les mots de passe)"
fi

echo "[up] construction et demarrage des conteneurs"
docker compose up -d --build

echo "[up] attente de l'API (60 s max)"
for _ in $(seq 1 60); do
  if curl -fsS http://localhost:3000/health >/dev/null 2>&1; then
    echo "[up] API prete : http://localhost:3000"
    echo "[up] etape suivante : docker compose exec api npm run seed"
    exit 0
  fi
  sleep 2
done

echo "[up] l'API ne repond pas ; logs :" >&2
docker compose logs --tail=40 api >&2
exit 1
