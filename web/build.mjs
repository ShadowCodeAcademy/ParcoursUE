import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = "dist";
mkdirSync(out, { recursive: true });

for (const fichier of ["index.html", "app.css", "app.js"]) {
  copyFileSync(fichier, join(out, fichier));
}

// URL de base de l'API backend (sans slash final). Vide = meme origine.
const base = (process.env.API_BASE_URL || "").replace(/\/+$/, "");
writeFileSync(join(out, "config.js"), `window.__API_BASE__ = ${JSON.stringify(base)};\n`);

console.log(`Build termine : dist/ (API_BASE_URL = ${base || "(meme origine)"})`);