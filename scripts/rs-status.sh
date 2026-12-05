#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Etat du jeu de repliques rs0 (compatible mongosh et mongo 4.4).
#   ./scripts/rs-status.sh
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

docker compose exec -T \
  -e MU="${MONGO_ROOT_USER:-parcoursue}" \
  -e MP="${MONGO_ROOT_PASSWORD:-changeme-dev-only}" \
  mongo1 bash -lc '
    if command -v mongosh >/dev/null 2>&1; then S=mongosh; else S=mongo; fi
    $S -u "$MU" -p "$MP" --authenticationDatabase admin --quiet --eval "
      const s = rs.status();
      print(\"ensemble : \" + s.set + \"  membres : \" + s.members.length);
      s.members.forEach(m => print(\"  \" + m.name + \"  \" + m.stateStr + \"  prio=\" + m.priority));
    "
  '
