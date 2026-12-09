// Busca secretos en los archivos que git versionaría (rastreados + nuevos no ignorados) o en todo el historial con --history.
// Solo informa archivo, línea y tipo de hallazgo: nunca imprime el valor encontrado.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const patterns = [
  ["clave privada", /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
  ["certificado PKCS#12", /\.(?:pfx|p12)$/i],
  ["token de GitHub", /gh[pousr]_[A-Za-z0-9]{30,}/],
  ["clave de Google", /AIza[0-9A-Za-z_-]{35}/],
  ["clave AWS", /AKIA[0-9A-Z]{16}/],
  ["URL con contraseña", /[a-z]+:\/\/[^:\s/"'`]+:[^@\s"'`$]{6,}@[^\s"'`]+/i],
  ["token de Decolecta", /\bsk_\d+\.[A-Za-z0-9]{20,}/],
  ["asignación de secreto", /\b(?:AUTH_SECRET|POSTGRES_PASSWORD|POSTGRES_APP_PASSWORD|SEED_PASSWORD|SUNAT_SOL_PASS|SUNAT_CERT_PASS|SMTP_PASSWORD|INVOICE_API_TOKEN|PRINT_BRIDGE_TOKEN|PRINT_AGENT_TOKEN|DOCUMENT_LOOKUP_TOKEN|GOOGLE_PLACES_API_KEY|REDIS_PASSWORD)\s*[=:]\s*["']?(?![a-z]+[A-Z]\w*\s*[,}]|\$\{|\?|\+|generar|cambiar|change|randomBytes|moddatos|tu-clave|password\b|<|\s|$|["']\s*$)[^\s"'#]{8,}/i]
];
const allow = [/^package-lock\.json$/, /^scripts\/secret-scan\.mjs$/];
// Historial ya revisado: claves demo del MySQL del sistema PHP retirado (UKUMARI, 2026-11-19). No dan acceso a nada
// vigente y el historial no se reescribe.
const reviewedHistory = new Set(["71d278ba .env.example"]);
const history = process.argv.includes("--history");
let findings = 0;

/** La plantilla se sube a git: toda clave secreta debe ir vacía o con el marcador «generar-…». */
function scanTemplate(name, text) {
  text.split(/\r?\n/).forEach((line, i) => {
    const m = /^([A-Z][A-Z0-9_]*(?:TOKEN|PASS|PASSWORD|SECRET|API_KEY))=(.*)$/.exec(line);
    if (m && m[2].trim() && !m[2].startsWith("generar-")) { console.log(`${name}:${i + 1}: valor en ${m[1]} (la plantilla debe ir sin secretos)`); findings++; }
  });
}

function scan(name, text) {
  if (reviewedHistory.has(name)) return;
  if (/(^|[\s/])\.env\.example$/.test(name)) return scanTemplate(name, text);
  if (allow.some(r => r.test(name))) return;
  if (patterns[1][1].test(name)) { console.log(`${name}: ${patterns[1][0]}`); findings++; return; }
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [label, re] of patterns) if (label !== "certificado PKCS#12" && re.test(line)) { console.log(`${name}:${i + 1}: ${label}`); findings++; }
  });
}

if (history) {
  const out = execFileSync("git", ["log", "--all", "-p", "--no-color", "--unified=0"], { maxBuffer: 1 << 30 }).toString();
  let file = "", commit = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("commit ")) commit = line.slice(7, 15);
    else if (line.startsWith("+++ b/")) file = line.slice(6);
    else if (line.startsWith("+") && !line.startsWith("+++")) scan(`${commit} ${file}`, line.slice(1));
  }
  for (const f of execFileSync("git", ["log", "--all", "--name-only", "--pretty=format:"]).toString().split("\n")) if (/\.(pfx|p12|pem|key)$|(^|\/)\.env$/.test(f)) { console.log(`historial: archivo sensible ${f}`); findings++; }
} else {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"]).toString().split("\n").filter(Boolean);
  for (const f of files) {
    try { if (statSync(f).size > 2_000_000) continue; } catch { continue; }
    const buf = readFileSync(f);
    if (buf.includes(0) && !patterns[1][1].test(f)) continue;
    scan(f, buf.toString("utf8"));
  }
}
console.log(findings ? `hallazgos: ${findings}` : "sin hallazgos");
process.exitCode = findings ? 1 : 0;
