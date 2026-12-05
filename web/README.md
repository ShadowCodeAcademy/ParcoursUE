# Interface statique ParcoursUE (Vercel)

Copie de `src/public/` adaptee au deploiement sur Vercel. L'API backend
(MongoDB + Neo4j, Docker) reste hebergee ailleurs et n'est pas touchee.

## Build local

```bash
cd web
npm run build
# dist/ contient index.html, app.css, app.js, config.js
```

Sans `API_BASE_URL`, `config.js` contient `window.__API_BASE__ = ""` : l'interface
appelle les routes relatives (`/api/...`), comme lorsqu'elle est servie par
l'API Docker sur `/ui`.

## Deploiement sur Vercel

1. Importer le dossier `web/` comme projet Vercel (ou le sous-dossier d'un
   monorepo).
2. Dans les variables d'environnement du projet Vercel, definir
   `API_BASE_URL` = URL publique du backend, par exemple
   `https://parcoursue-api.example.com` (sans slash final).
3. Deployer. Vercel execute `npm run build` et sert `dist/`.

## CORS (deja configure cote backend)

Le backend expose maintenant un middleware CORS pilote par la variable
`CORS_ORIGIN` (voir `.env.example` et `docker-compose.yml`). Par defaut
`*` (toutes les origines, lecture publique). Pour restreindre a l'origine
Vercel, definir `CORS_ORIGIN=https://<projet>.vercel.app` dans `.env`
puis `docker compose up -d api` (ou rebuild si le code a change).