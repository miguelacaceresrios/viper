// Publica una versión nueva: sube el número en todos los archivos, hace commit,
// crea la etiqueta vX.Y.Z y la sube. Al llegar la etiqueta a GitHub, el workflow
// "Release" compila los instaladores y los publica.
//
// Uso:
//   npm run release              -> patch (1.0.1 -> 1.0.2)
//   npm run release -- minor     -> 1.0.1 -> 1.1.0
//   npm run release -- major     -> 1.0.1 -> 2.0.0
//   npm run release -- 1.4.0     -> versión exacta
//   npm run release -- --dry-run -> muestra qué haría sin tocar nada

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const bump = args.find((a) => !a.startsWith("--")) ?? "patch";

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const fail = (msg) => {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
};

// 1. Comprobaciones previas
const branch = git("rev-parse", "--abbrev-ref", "HEAD");
if (branch !== "main") fail(`Estás en la rama "${branch}". Las versiones se publican desde main.`);
if (git("status", "--porcelain")) fail("Hay cambios sin commit. Haz commit o descártalos antes de publicar.");

// 2. Calcular la versión nueva
const current = JSON.parse(readFileSync("package.json", "utf8")).version;
const [maj, min, pat] = current.split(".").map(Number);
const next =
  bump === "major"
    ? `${maj + 1}.0.0`
    : bump === "minor"
      ? `${maj}.${min + 1}.0`
      : bump === "patch"
        ? `${maj}.${min}.${pat + 1}`
        : bump;
if (!/^\d+\.\d+\.\d+$/.test(next)) fail(`"${bump}" no es patch, minor, major ni una versión X.Y.Z.`);
const tag = `v${next}`;
if (git("tag", "--list", tag)) fail(`La etiqueta ${tag} ya existe.`);

// 3. Reemplazos de texto (no se reescriben los JSON para no romper su formato)
const esc = (s) => s.replace(/\./g, "\\.");
const edits = [
  ["package.json", new RegExp(`"version": "${esc(current)}"`), 1],
  ["package-lock.json", new RegExp(`"version": "${esc(current)}"`), 2], // raíz y packages[""]
  ["src-tauri/tauri.conf.json", new RegExp(`"version": "${esc(current)}"`), 1],
  ["src-tauri/Cargo.toml", new RegExp(`^version = "${esc(current)}"`, "m"), 1],
  ["src-tauri/Cargo.lock", new RegExp(`(name = "viper"\\r?\\n)version = "${esc(current)}"`), 1],
];

for (const [file, pattern, times] of edits) {
  let text = readFileSync(file, "utf8");
  for (let i = 0; i < times; i++) {
    if (!pattern.test(text)) fail(`No encontré la versión ${current} en ${file}. No se cambió nada.`);
    text = text.replace(pattern, (match) => match.replace(current, next));
  }
  if (!dryRun) writeFileSync(file, text);
}

// 4. Notas: los commits desde la etiqueta anterior
let previous = "";
try {
  previous = git("describe", "--tags", "--abbrev=0");
} catch {
  /* primera versión con etiqueta */
}
const notes = git("log", "--format=- %s", previous ? `${previous}..HEAD` : "HEAD");

console.log(`\nViper ${current} → ${next}${dryRun ? "  (simulación)" : ""}\n`);
console.log(notes || "(sin commits nuevos)");

if (dryRun) {
  console.log("\nSimulación: no se modificó ningún archivo.");
  process.exit(0);
}

// 5. Commit, etiqueta y subida
git("add", ...edits.map(([file]) => file));
git("commit", "-m", `chore(release): ${tag}`, "-m", notes);
git("tag", "-a", tag, "-m", `Viper ${next}\n\n${notes}`);
git("push", "origin", "main");
git("push", "origin", tag);

console.log(`\n✔ ${tag} publicada. GitHub Actions está compilando los instaladores:`);
console.log("  https://github.com/miguelacaceresrios/viper/actions");
console.log(`  Cuando termine, aparecerán en https://github.com/miguelacaceresrios/viper/releases/tag/${tag}`);
