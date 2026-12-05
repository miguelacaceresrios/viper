// Compila Viper e instala la versión actual en esta PC, sin pasos manuales.
//
// Uso:
//   npm run app:install                   -> compila e instala
//   npm run app:install -- --skip-build   -> instala el último instalador ya compilado

import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const skipBuild = process.argv.includes("--skip-build");
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const setup = join("src-tauri", "target", "release", "bundle", "nsis", `Viper_${version}_x64-setup.exe`);
const installed = join(process.env.LOCALAPPDATA ?? "", "Viper", "viper.exe");

if (process.platform !== "win32") {
  console.error("✖ Viper solo se instala en Windows.");
  process.exit(1);
}

if (!skipBuild) {
  // Con la clave de firma local se generan también los artefactos del actualizador;
  // sin ella se compila igual, solo que sin firmar.
  const key = join(homedir(), ".tauri", "viper.key");
  const signed = existsSync(key) || !!process.env.TAURI_SIGNING_PRIVATE_KEY;
  const env = { ...process.env };
  if (!env.TAURI_SIGNING_PRIVATE_KEY && signed) {
    env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(key, "utf8").trim();
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= "";
  }
  console.log(`Compilando Viper ${version}${signed ? " (firmado)" : ""}…`);
  const extra = signed ? "" : " -- --config src-tauri/tauri.nosign.conf.json";
  execSync(`npm run app:build${extra}`, { stdio: "inherit", env });
}
if (!existsSync(setup)) {
  console.error(`✖ No existe ${setup}. Compila primero (sin --skip-build).`);
  process.exit(1);
}

// Cerrar la ventana solo la esconde en la bandeja, así que hay que terminar el proceso.
const running = execSync('tasklist /FI "IMAGENAME eq viper.exe" /NH', { encoding: "utf8" });
if (running.toLowerCase().includes("viper.exe")) {
  console.log("Cerrando Viper…");
  execSync("taskkill /IM viper.exe /F", { stdio: "ignore" });
}

console.log(`Instalando ${setup}…`);
execSync(`"${setup}" /S`, { stdio: "inherit" });

if (existsSync(installed)) {
  spawn(installed, { detached: true, stdio: "ignore" }).unref();
  console.log(`✔ Viper ${version} instalado y abierto.`);
} else {
  console.log(`✔ Viper ${version} instalado.`);
}
