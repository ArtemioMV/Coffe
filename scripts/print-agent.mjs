// Agente de impresión del local. Corre en una PC del restaurante, en la misma red que las impresoras térmicas.
// Pide los trabajos al sistema (HTTPS saliente: funciona aunque el servidor esté en internet) y los envía a cada
// impresora por TCP (ESC/POS, puerto 9100). Sin dependencias: solo Node 22.
//
// Uso:  node --env-file=.env.agente print-agent.mjs
// .env.agente (git lo ignora, como todo .env.*):
//   PRINT_AGENT_SERVER=https://tu-dominio   (dirección del sistema)
//   PRINT_AGENT_TOKEN=...                   (clave de Gestión del restaurante → Impresoras → Generar clave)
import { createConnection } from "node:net";

const server = (process.env.PRINT_AGENT_SERVER || "").replace(/\/+$/, "");
const token = process.env.PRINT_AGENT_TOKEN || "";
const url = (() => { try { return new URL(server); } catch { return null; } })();
if (!url || token.length < 40) {
  console.error("Configura PRINT_AGENT_SERVER (dirección del sistema) y PRINT_AGENT_TOKEN (clave generada en Gestión → Impresoras).");
  process.exit(1);
}
if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
  console.error("PRINT_AGENT_SERVER debe usar https:// (la clave viaja en cada consulta).");
  process.exit(1);
}

const log = message => console.log(`${new Date().toLocaleString("es-PE", { timeZone: "America/Lima" })} · ${message}`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
// Trabajos ya impresos en esta sesión: si el servidor los reenvía (respuesta perdida), se confirman sin imprimir de nuevo.
const printed = new Set();
let stopping = false;
process.on("SIGINT", () => { stopping = true; log("Deteniendo el agente…"); });
process.on("SIGTERM", () => { stopping = true; });

/** Misma regla que el servidor: solo impresoras de la red del local. */
function localHost(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some(n => n > 255)) return false;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

const ESC = 0x1b, GS = 0x1d;
/** Texto → bytes ESC/POS. Líneas con «## » en negrita y doble alto; corte parcial al final. */
function escpos(text) {
  const parts = [Buffer.from([ESC, 0x40, ESC, 0x74, 16])]; // iniciar + página de códigos Windows-1252
  for (const raw of text.split("\n")) {
    const strong = raw.startsWith("## ");
    const line = Buffer.from((strong ? raw.slice(3) : raw).replace(/[^ -ÿ]/g, " "), "latin1");
    parts.push(strong ? Buffer.concat([Buffer.from([ESC, 0x45, 1, GS, 0x21, 0x01]), line, Buffer.from([0x0a, GS, 0x21, 0x00, ESC, 0x45, 0])]) : Buffer.concat([line, Buffer.from([0x0a])]));
  }
  parts.push(Buffer.from([0x0a, 0x0a, 0x0a, 0x0a, GS, 0x56, 0x01]));
  return Buffer.concat(parts);
}

function send(job) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: job.host, port: job.port });
    socket.setTimeout(8000, () => socket.destroy(new Error("La impresora no respondió a tiempo")));
    socket.on("error", error => reject(error));
    socket.on("connect", () => socket.end(escpos(job.text), () => resolve()));
  });
}

async function report(job, result) {
  const response = await fetch(`${server}/api/v1/print-agent/jobs/${job.id}/result`, { method: "POST", headers, body: JSON.stringify({ ...result, lease: job.lease }), signal: AbortSignal.timeout(15000) });
  if (!response.ok && response.status !== 409) throw new Error(`El sistema respondió ${response.status}`);
}

async function handle(job) {
  if (!printed.has(job.id)) {
    if (!localHost(job.host)) return report(job, { ok: false, error: "La IP de la impresora no es de la red local" });
    try { await send(job); printed.add(job.id); if (printed.size > 500) printed.delete(printed.values().next().value); log(`Impreso en ${job.host}:${job.port}`); }
    catch (error) {
      log(`No se pudo imprimir en ${job.host}:${job.port}: ${error.message}`);
      return report(job, { ok: false, error: `Sin conexión con la impresora ${job.host}:${job.port}` });
    }
  }
  await report(job, { ok: true });
}

log(`Agente de impresión activo. Sistema: ${url.origin}`);
let pause = 0;
while (!stopping) {
  try {
    const response = await fetch(`${server}/api/v1/print-agent/jobs/claim`, { method: "POST", headers, body: "{}", signal: AbortSignal.timeout(45000) });
    if (response.status === 401) { log("Clave rechazada: genera una nueva en Gestión → Impresoras y actualiza PRINT_AGENT_TOKEN."); await wait(60000); continue; }
    if (!response.ok) throw new Error(`El sistema respondió ${response.status}`);
    const { jobs } = await response.json();
    for (const job of jobs) await handle(job).catch(error => log(`No se pudo informar el resultado: ${error.message}`));
    pause = 0;
  } catch (error) {
    pause = Math.min(60000, pause ? pause * 2 : 2000);
    log(`Sin conexión con el sistema (${error.message}). Reintento en ${pause / 1000} s.`);
    await wait(pause);
  }
}
