// Comprueba que .env.example, el código y compose.yml digan lo mismo. No lee .env.
//   npm run env:check
// 1. Toda clave de .env.example la usa alguien (si no, sobra).
// 2. Toda variable que el código lee del entorno está en .env.example.
// 3. Toda variable que leen la web o el worker les llega en compose.yml (si no, falla solo en Docker).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const keysOf = text => [...text.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(m => m[1]);
const template = new Set(keysOf(readFileSync(".env.example", "utf8")));
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"]).toString().split("\n")
  .filter(f => /^(apps|packages|scripts|infra)\/.*\.(m?[jt]sx?|mts|sh|conf|template|prisma)$|^compose[^/]*\.yml$|^Dockerfile$/.test(f))
  .filter(f => !["scripts/env-check.mjs", "scripts/setup-env.mjs", "scripts/secret-scan.mjs"].includes(f));

// Las pone la plataforma, las pruebas o el agente de impresión (que usa su propio .env.agente): no van en la plantilla.
const outside = new Set(["NODE_ENV", "NODE_IMAGE", "PORT", "HOSTNAME", "CI", "RESTAURANT_E2E", "RESTAURANT_E2E_RUN", "PRINT_AGENT_SERVER", "PRINT_AGENT_TOKEN"]);
const read = new Map(); // variable → archivos que la leen del entorno
const mention = new Set(); // claves de la plantilla citadas en algún archivo
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const found = [...text.matchAll(/process\.env(?:\.|\[["'])([A-Z][A-Z0-9_]*)/g)].map(m => m[1]);
  if (/\.(yml|sh|conf|template)$|Dockerfile$/.test(file)) found.push(...[...text.matchAll(/\$\{([A-Z][A-Z0-9_]*)[^}]*\}|\$([A-Z][A-Z0-9_]+)\b/g)].map(m => m[1] ?? m[2]));
  if (file.endsWith(".prisma")) found.push(...[...text.matchAll(/env\("([A-Z][A-Z0-9_]*)"\)/g)].map(m => m[1]));
  for (const key of found) read.set(key, [...(read.get(key) ?? []), file]);
  for (const key of template) if (new RegExp(`\\b${key}\\b`).test(text)) mention.add(key);
}

// Variables que compose.yml entrega a cada servicio.
const compose = readFileSync("compose.yml", "utf8");
const service = name => new Set(keysOf((compose.split(new RegExp(`^  ${name}:\\s*$`, "m"))[1] ?? "").split(/^  [a-z-]+:\s*$/m)[0].replace(/^\s+([A-Z][A-Z0-9_]*):/gm, "$1=")));
const appReads = dir => new Set([...read].filter(([, f]) => f.some(x => x.startsWith(dir))).map(([k]) => k));

const problems = [];
const unused = [...template].filter(k => !mention.has(k));
if (unused.length) problems.push(`Sobran en .env.example (nadie las usa): ${unused.join(", ")}`);
const missing = [...read.keys()].filter(k => !template.has(k) && !outside.has(k) && !/^[A-Z]+_(?:IMAGE|ARG)$/.test(k) && read.get(k).some(f => !f.startsWith("scripts/")));
if (missing.length) problems.push(`Se leen del entorno pero faltan en .env.example: ${missing.map(k => `${k} (${read.get(k)[0]})`).join(", ")}`);
for (const [name, dir] of [["web", "apps/web/"], ["worker", "apps/worker/"]]) {
  const given = service(name);
  const lost = [...appReads(dir)].filter(k => !given.has(k) && !outside.has(k));
  if (lost.length) problems.push(`El servicio ${name} las lee pero compose.yml no se las pasa: ${lost.join(", ")}`);
}
console.log(problems.length ? problems.join("\n") : `Variables alineadas: ${template.size} en .env.example, todas usadas y entregadas a Docker.`);
process.exitCode = problems.length ? 1 : 0;
