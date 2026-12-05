import "dotenv/config";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const token = process.env.PRINT_BRIDGE_TOKEN || "";
if (token.length < 32 || !process.env.PRINTER_HOST) throw new Error("Configura PRINT_BRIDGE_TOKEN (32 caracteres) y PRINTER_HOST");
const directory = resolve(".cache/print-bridge");
await mkdir(directory, { recursive: true });
let printing = false;
const server = createServer(async (request, response) => {
  const send = (status, value) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(value)); };
  const authorization = Buffer.from(request.headers.authorization || ""), expected = Buffer.from(`Bearer ${token}`);
  if (authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) return send(401, { error: "Sin autorización" });
  if (request.method !== "POST" || request.url !== "/print") return send(404, { error: "Ruta no encontrada" });
  const key = String(request.headers["idempotency-key"] || "");
  if (!/^[a-zA-Z0-9_-]{10,150}$/.test(key)) return send(400, { error: "Clave de impresión inválida" });
  const id = createHash("sha256").update(key).digest("hex"), file = join(directory, `${id}.json`);
  try { const previous = JSON.parse(await readFile(file, "utf8")); return send(200, previous); } catch {}
  if (printing) return send(503, { error: "Impresora ocupada; reintenta con la misma clave" });
  let text = "";
  try {
    for await (const chunk of request) { text += chunk; if (Buffer.byteLength(text) > 32768) return send(413, { error: "Documento demasiado grande" }); }
    const data = JSON.parse(text);
    if (typeof data.text !== "string" || data.text.length > 16000) return send(422, { error: "Documento inválido" });
    printing = true;
    const content = data.text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, " ");
    await new Promise((done, fail) => {
      const socket = createConnection({ host: process.env.PRINTER_HOST, port: Number(process.env.PRINTER_PORT || 9100) });
      socket.setTimeout(5000, () => socket.destroy(new Error("Tiempo de impresión agotado")));
      socket.on("error", fail);
      socket.on("connect", () => socket.end(Buffer.concat([Buffer.from([27, 64, 27, 116, 16]), Buffer.from(content, "latin1"), Buffer.from([10, 10, 10, 29, 86, 0])]), done));
    });
    const result = { accepted: true, jobId: id, status: "SENT_TO_PRINTER" };
    await writeFile(file, JSON.stringify(result)); send(200, result);
  } catch { send(503, { error: "La impresora no confirmó la conexión; verifica su estado antes de reintentar" }); }
  finally { printing = false; }
});
server.listen(Number(process.env.PRINT_BRIDGE_PORT || 9191), process.env.PRINT_BRIDGE_BIND || "127.0.0.1", () => console.log("Agente de impresión activo; acceso con token"));
