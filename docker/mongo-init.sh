#!/usr/bin/env bash
# Initialisation du jeu de repliques rs0 et creation de l'utilisateur root.
#
# Ce conteneur partage l'espace reseau de mongo1 (network_mode: service:mongo1) :
# il se connecte donc a 127.0.0.1, ce qui lui permet de beneficier de
# l'exception "localhost" de MongoDB pour creer le premier utilisateur. Une
# connexion distante serait refusee tant qu'aucun utilisateur n'existe.
#
# Compatible mongosh (images 5.0+) et mongo (images 4.4, CPU sans AVX).
set -euo pipefail

USER_NAME="${MONGO_ROOT_USER:-parcoursue}"
USER_PASSWORD="${MONGO_ROOT_PASSWORD:-changeme-dev-only}"
HOST="127.0.0.1:27017"

if command -v mongosh >/dev/null 2>&1; then
  SHELL_BIN="mongosh"
elif command -v mongo >/dev/null 2>&1; then
  SHELL_BIN="mongo"
else
  echo "[mongo-init] ni mongosh ni mongo disponibles dans l'image" >&2
  exit 1
fi
echo "[mongo-init] shell utilise : ${SHELL_BIN}"

echo "[mongo-init] attente de mongod sur ${HOST}"
for _ in $(seq 1 60); do
  if "$SHELL_BIN" --host "$HOST" --quiet --eval 'db.adminCommand({ping: 1}).ok' >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

# Deja initialise ? On tente une connexion authentifiee.
if "$SHELL_BIN" --host "$HOST" -u "$USER_NAME" -p "$USER_PASSWORD" --authenticationDatabase admin \
     --quiet --eval 'const s = rs.status(); if (s.ok !== 1 || !s.members) { throw new Error("pas de jeu de repliques"); }' \
     >/dev/null 2>&1; then
  echo "[mongo-init] jeu de repliques deja initialise et utilisateur present"
  exit 0
fi

# rs.initiate() peut echouer si les autres noeuds ne repondent pas encore :
# on reessaie quelques fois (le delai interne de Mongo est de 1 s).
echo "[mongo-init] initialisation du jeu de repliques rs0"
for attempt in $(seq 1 20); do
  result="$("$SHELL_BIN" --host "$HOST" --quiet --eval '
    const status = rs.status();
    if (status.ok === 1 && status.members) {
      print("DEJA");
    } else {
      rs.initiate({
        _id: "rs0",
        members: [
          { _id: 0, host: "mongo1:27017", priority: 2 },
          { _id: 1, host: "mongo2:27017", priority: 1 },
          { _id: 2, host: "mongo3:27017", priority: 1 }
        ]
      });
      print("INIT");
    }
  ' 2>&1)" || true

  case "$result" in
    *DEJA*)
      echo "[mongo-init] jeu de repliques deja initialise"
      break
      ;;
    *INIT*)
      echo "[mongo-init] rs.initiate() accepte"
      break
      ;;
    *)
      echo "[mongo-init] tentative ${attempt}/20 : $(printf '%s' "$result" | head -n 1 | cut -c1-160)"
      if [ "$attempt" -eq 20 ]; then
        echo "[mongo-init] impossible d'initialiser le jeu de repliques" >&2
        exit 1
      fi
      sleep 3
      ;;
  esac
done

echo "[mongo-init] attente du primaire"
primary="false"
for _ in $(seq 1 60); do
  if "$SHELL_BIN" --host "$HOST" --quiet --eval 'print(db.isMaster().ismaster)' 2>/dev/null | grep -q true; then
    primary="true"
    break
  fi
  sleep 2
done

if [ "$primary" != "true" ]; then
  echo "[mongo-init] aucun primaire elu apres 120 s" >&2
  exit 1
fi

echo "[mongo-init] creation de l'utilisateur ${USER_NAME}"
# Sous l'exception "localhost", usersInfo (getUser) est interdit : on tente
# directement createUser et on tolere l'erreur "deja existant" (code 51003).
"$SHELL_BIN" --host "$HOST" --quiet --eval "
  try {
    db.getSiblingDB('admin').createUser({
      user: '${USER_NAME}',
      pwd: '${USER_PASSWORD}',
      roles: [{ role: 'root', db: 'admin' }]
    });
    print('[mongo-init] utilisateur cree');
  } catch (e) {
    if (e.code === 51003 || /already exists/i.test(e.message)) {
      print('[mongo-init] utilisateur deja present');
    } else {
      throw e;
    }
  }
"

echo "[mongo-init] termine"
