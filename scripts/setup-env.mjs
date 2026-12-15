// Crea o completa .env usando .env.example como plantilla (mismo orden y comentarios).
//   npm run env:setup             agrega lo que falte; conserva todos tus valores
//   npm run env:setup -- --prune  además quita variables que la plantilla ya no tiene
//                                 (antes guarda una copia en backups/)
//   npm run env:setup -- --update-dev-ports migra los puertos locales anteriores
// Nunca imprime valores: solo nombres de variables.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

const prune = process.argv.includes("--prune");
const updateDevPorts = process.argv.includes("--update-dev-ports");
const envFile = resolve(".env");
const template = readFileSync(resolve(".env.example"), "utf8").replace(/\r\n/g, "\n");
const current = existsSync(envFile) ? readFileSync(envFile, "utf8").replace(/\r\n/g, "\n") : "";

// Valores actuales (si una clave se repite, gana la última, como en dotenv).
const values = new Map();
for (const line of current.split("\n")) {
  const m = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
  if (m) values.set(m[1], m[2]);
}
const placeholder = v => v === undefined || v.startsWith("generar-") || v.includes(":CAMBIAR@");
const updated = [];
if (updateDevPorts) {
  for (const [portKey, urlKey, oldPort] of [
    ["POSTGRES_PORT", "DATABASE_URL", "55432"],
    ["REDIS_PORT", "REDIS_URL", "56379"]
  ]) {
    const newPort = template.match(new RegExp(`^${portKey}=(\\d+)$`, "m"))[1];
    const port = values.get(portKey);
    if (port !== undefined && port !== oldPort && port !== newPort) continue;
    if (port === oldPort) {
      values.set(portKey, newPort);
      updated.push(portKey);
    }
    const url = values.get(urlKey);
    // Conserva credenciales, ruta y parámetros. Solo cambia el puerto de una URL local.
    const address = new RegExp(`^(["']?\\w+://(?:[^/?#]*@)?(?:localhost|127\\.0\\.0\\.1|\\[::1\\]):)${oldPort}(?=[/?#"'\\s]|$)`, "i");
    const nextUrl = url?.replace(address, (_, prefix) => `${prefix}${newPort}`);
    if (nextUrl !== url) {
      values.set(urlKey, nextUrl);
      updated.push(urlKey);
    }
  }
}
const secrets = {
  AUTH_SECRET: () => randomBytes(48).toString("hex"),
  POSTGRES_PASSWORD: () => randomBytes(24).toString("hex"),
  POSTGRES_APP_PASSWORD: () => randomBytes(24).toString("hex"),
  SEED_PASSWORD: () => randomBytes(18).toString("base64url")
};

const added = [], generated = [];
const templateKeys = new Set();
const output = [];
for (const line of template.split("\n")) {
  const m = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
  if (!m) { output.push(line); continue; }
  const [, key, example] = m;
  templateKeys.add(key);
  let value = values.get(key);
  if (placeholder(value)) {
    if (secrets[key] && (value === undefined || value.startsWith("generar-"))) { value = secrets[key](); generated.push(key); }
    else if (key === "DATABASE_URL") {
      const get = (k, d) => (placeholder(values.get(k)) ? undefined : values.get(k)) ?? d;
      value = `postgresql://${get("POSTGRES_USER", "restaurant")}:${encodeURIComponent(values.get("POSTGRES_PASSWORD"))}@127.0.0.1:${get("POSTGRES_PORT", "35432")}/${get("POSTGRES_DB", "restaurant")}?schema=public`;
      generated.push(key);
    } else if (value === undefined) { value = example; added.push(key); }
  }
  values.set(key, value);
  output.push(`${key}=${value}`);
}

// DATABASE_URL depende de POSTGRES_PASSWORD: si la contraseña se acaba de generar, se recalcula la URL.
if (generated.includes("POSTGRES_PASSWORD") && !generated.includes("DATABASE_URL")) {
  const i = output.findIndex(l => l.startsWith("DATABASE_URL="));
  if (i >= 0 && output[i].includes(":CAMBIAR@")) output[i] = output[i].replace(":CAMBIAR@", `:${encodeURIComponent(values.get("POSTGRES_PASSWORD"))}@`);
}

const extra = [...values.keys()].filter(k => !templateKeys.has(k));
if (extra.length && !prune) {
  output.push("", "# ---- Variables que la plantilla ya no usa (npm run env:setup -- --prune las quita) ----");
  for (const k of extra) output.push(`${k}=${values.get(k)}`);
}
if (updated.length || (prune && extra.length && existsSync(envFile))) {
  mkdirSync(resolve("backups"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reason = updated.length ? "actualizar-puertos" : "limpiar";
  copyFileSync(envFile, resolve("backups", `env-antes-de-${reason}-${stamp}.env`));
}

writeFileSync(envFile, output.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n", { mode: 0o600 });
mkdirSync(".cache", { recursive: true });

console.log(`.env listo (${templateKeys.size} variables de la plantilla).`);
if (added.length) console.log(`  Agregadas con valor por defecto: ${added.join(", ")}`);
if (generated.length) console.log(`  Generadas (secretos/URL): ${generated.join(", ")}`);
if (updated.length) console.log(`  Puertos locales actualizados (copia en backups/): ${updated.join(", ")}`);
if (extra.length) console.log(prune
  ? `  Quitadas (copia en backups/): ${extra.join(", ")}`
  : `  Sin uso, al final del archivo: ${extra.join(", ")} — usa --prune para quitarlas`);
