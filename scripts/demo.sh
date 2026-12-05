#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# E10 - scripts/demo.sh : rejoue la demonstration des requetes Q1 a Q10.
#   docker compose exec api bash scripts/demo.sh
#   ou, depuis l'hote :  bash scripts/demo.sh   (API sur localhost:3000)
# ---------------------------------------------------------------------------
set -uo pipefail

# Charge .env si present (cle d'API, port), sans ecraser l'environnement.
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

API="${API_URL:-http://localhost:3000}"
KEY="${API_KEY:-dev-api-key}"

section() { printf "\n\033[1m=== %s ===\033[0m\n" "$1"; }
call() { curl -sS -H "x-api-key: ${KEY}" -w "\n[HTTP %{http_code}]\n" "${API}$1"; }
post() { curl -sS -X POST -H "content-type: application/json" -H "x-api-key: ${KEY}" \
           -d "$2" -w "\n[HTTP %{http_code}]\n" "${API}$1"; }

if ! curl -fsS "${API}/health" >/dev/null 2>&1; then
  echo "L'API ne repond pas sur ${API}. Lancer : docker compose up -d puis npm run seed" >&2
  exit 1
fi

section "0. Sante de l'API et des deux bases"
call /api/health

MATRICULE="$(call "/api/students?limit=1" | grep -o '"matricule": *"[^"]*"' | head -1 | cut -d'"' -f4)"
UE_CIBLE="$(call "/api/ues?filiere=GL&semestre=S6&limit=1" | grep -o '"code": *"[^"]*"' | head -1 | cut -d'"' -f4)"

echo "Etudiant de demonstration : ${MATRICULE:-introuvable}"
echo "UE de fin de cycle        : ${UE_CIBLE:-introuvable}"

if [ -z "${MATRICULE}" ] || [ -z "${UE_CIBLE}" ]; then
  echo "Donnees absentes : lancer 'npm run seed' dans le conteneur api." >&2
  exit 1
fi

section "Q1 - releve de notes de ${MATRICULE}"
RELEVE="$(call "/api/students/${MATRICULE}/releve")"
echo "${RELEVE}"

# UE effectivement presente dans le dossier (pour la saisie de note E5)
UE_DOSSIER="$(printf '%s' "${RELEVE}" | grep -o '"code": *"UE-[A-Z]*-[0-9]*"' | head -1 | grep -o 'UE-[A-Z]*-[0-9]*')"
UE_DOSSIER="${UE_DOSSIER:-${UE_CIBLE}}"
echo "UE du dossier utilisee pour E5 : ${UE_DOSSIER}"

section "Q2 - prerequis directs et indirects de ${UE_CIBLE}"
call "/api/ues/${UE_CIBLE}/prerequis"

section "Q3 - etudiants bloques par ${UE_CIBLE}"
call "/api/ues/${UE_CIBLE}/etudiants-bloques?limit=3"

section "Q4 - parcours le plus court de ${MATRICULE} vers ${UE_CIBLE}"
call "/api/students/${MATRICULE}/parcours/${UE_CIBLE}"

section "Q5 - etudiants de moyenne inferieure a 10"
call "/api/students?moyenneMax=10&limit=3"

section "Q6 - taux de reussite par UE (les 5 plus faibles)"
call "/api/analytics/reussite-ue?limit=5"

section "Q7 - controle d'inscription de ${MATRICULE} a ${UE_CIBLE}"
post /api/inscriptions/verifier "{\"matricule\":\"${MATRICULE}\",\"code\":\"${UE_CIBLE}\"}"

section "Q8 - UE goulots d'etranglement"
call "/api/analytics/goulots?limit=5"

section "Q9 - moyenne par promotion"
call /api/analytics/moyennes-promotions

section "Q10 - detection de cycles de prerequis"
call /api/maquette/cycles

section "E5 - saisie de note et verrouillage optimiste"
call "/api/notes/${MATRICULE}/${UE_DOSSIER}"
VERSION="$(call "/api/notes/${MATRICULE}/${UE_DOSSIER}" | grep -o '"version": *[0-9]*' | head -1 | grep -o '[0-9]*')"
echo "Version courante : ${VERSION:-inconnue}"
echo "Deux enseignants saisissent la meme note avec la meme version :"
post /api/notes "{\"matricule\":\"${MATRICULE}\",\"code\":\"${UE_DOSSIER}\",\"note\":14,\"version\":${VERSION}}" &
post /api/notes "{\"matricule\":\"${MATRICULE}\",\"code\":\"${UE_DOSSIER}\",\"note\":16,\"version\":${VERSION}}" &
wait

section "Fin de la demonstration"
echo "Experiences complementaires :"
echo "  npm run bench                       # E8 - index avant/apres"
echo "  npm run panne  -- --w=1             # E4 - panne du primaire"
echo "  docker compose exec api node scripts/panne.js --w=majority"
echo "  npm run concurrence                 # E5 - mise a jour perdue / version"
echo "  docker compose exec api node scripts/cycle.js --add"
