import { db } from "@restaurant/database";
import { buildQrText, buildUblCreditNote, buildUblInvoice, type BuiltUblDocument, type SunatSnapshot } from "./ubl";
import { loadPfxFile, signUblXml } from "./sign";
import { getStatusCdr, sendBillToSunat, SunatFault, SunatTransportError, type SunatEnv, type SunatSendResult } from "./soap";

/*
 * Ciclo de vida de una boleta, factura o nota de crédito enviada directo a SUNAT:
 *
 *   PENDING  → aún no enviada o SUNAT confirmó que no la registró: se puede enviar.
 *   UNKNOWN  → se envió pero no llegó respuesta (timeout, red, HTTP 5xx). NO se marca rechazada:
 *              se reconcilia (consulta de CDR o reenvío idéntico) antes de decidir.
 *   ISSUED   → CDR aceptado (código 0) o aceptado con observaciones (4000+).
 *   REJECTED → CDR o error 2000–3999, o 1032: el número quedó rechazado; se emite uno nuevo.
 *   FAILED   → excepción 0100–1999 que requiere corregir algo (clave SOL, perfil, certificado, datos).
 *              No se registró en SUNAT; caja puede reintentar tras corregir.
 *   REVIEW   → SUNAT indica que el número ya existía con otros datos (1033) sin que este sistema
 *              lo hubiera enviado antes: requiere revisión humana de la serie.
 */

/** Excepciones transitorias de SUNAT: el servicio no pudo atender; reintentar más tarde. */
const TRANSIENT = new Set([100, 109, 130, 131, 133, 200]);
const LOCK_MS = 120_000;
const MAX_DELAY_MS = 60 * 60_000;

export const currentEnv = (): SunatEnv => (process.env.SUNAT_ENV === "prod" ? "prod" : "beta");
export const sunatDirectConfigured = () => Boolean(process.env.SUNAT_SOL_USER && process.env.SUNAT_SOL_PASS && process.env.SUNAT_CERT_PATH);

/** Espera progresiva: 1, 2, 4, 8… minutos, con tope de 60 minutos. */
export function backoffMs(attempt: number) {
  return Math.min(MAX_DELAY_MS, 60_000 * 2 ** Math.max(0, attempt - 1));
}

type Doc = NonNullable<Awaited<ReturnType<typeof loadDocument>>>;
const loadDocument = (id: string) => db.issuedDocument.findUnique({ where: { id }, include: { relatedDocument: true } });

const typeCodeOf = (type: string) => (type === "FACTURA" ? "01" : type === "BOLETA" ? "03" : "07");

function build(doc: Doc): BuiltUblDocument {
  const geo = {
    ubigeo: process.env.SUNAT_UBIGEO || "060101",
    localCode: process.env.SUNAT_LOCAL_CODE || "0000",
    department: process.env.SUNAT_DEPARTMENT || "CAJAMARCA",
    province: process.env.SUNAT_PROVINCE || "CAJAMARCA",
    district: process.env.SUNAT_DISTRICT || "CAJAMARCA"
  };
  const snapshot = doc.snapshot as SunatSnapshot;
  const base = { series: doc.series, number: doc.number, createdAt: doc.createdAt, snapshot, ...geo };
  if (doc.type === "BOLETA" || doc.type === "FACTURA") return buildUblInvoice({ ...base, type: doc.type });
  if (doc.type === "NOTA_CREDITO" && doc.relatedDocument && (doc.relatedDocument.type === "BOLETA" || doc.relatedDocument.type === "FACTURA")) {
    return buildUblCreditNote({
      ...base,
      referenceType: doc.relatedDocument.type,
      referenceSeries: doc.relatedDocument.series,
      referenceNumber: doc.relatedDocument.number,
      reasonCode: doc.noteReasonCode || "01",
      reason: doc.noteReason || "Anulación de la operación"
    });
  }
  throw new Error(`Tipo de documento no soportado para SUNAT: ${doc.type}`);
}

const credentials = (doc: Doc) => ({
  ruc: (doc.snapshot as SunatSnapshot).business.ruc.trim(),
  solUser: process.env.SUNAT_SOL_USER!,
  solPass: process.env.SUNAT_SOL_PASS!
});

async function finish(id: string, data: Parameters<typeof db.issuedDocument.update>[0]["data"]) {
  await db.issuedDocument.update({ where: { id }, data: { ...data, lockedUntil: null } });
}

async function fromCdr(doc: Doc, env: SunatEnv, cdr: SunatSendResult, note?: string) {
  const summary = [cdr.cdrDescription, ...cdr.notes, note].filter(Boolean).join("; ").slice(0, 400);
  const code = Number(cdr.cdrCode);
  await finish(doc.id, {
    status: cdr.accepted ? "ISSUED" : "REJECTED",
    providerReference: `SUNAT-${env.toUpperCase()}-CDR-${cdr.cdrCode}`,
    cdrCode: cdr.cdrCode,
    cdrDescription: summary,
    cdrXml: cdr.cdrXml,
    nextAttemptAt: null,
    error: cdr.accepted ? null : `SUNAT (${cdr.cdrCode}): ${summary}`.slice(0, 300) + (code >= 2000 && code <= 3999 ? " Emite un documento nuevo." : "")
  });
}

async function later(doc: Doc, status: "PENDING" | "UNKNOWN", error: string, attempt: number) {
  await finish(doc.id, { status, error: error.slice(0, 300), nextAttemptAt: new Date(Date.now() + backoffMs(attempt)) });
}

/** Consulta el CDR cuando SUNAT ofrece el servicio (producción, series F). Devuelve null si no aplica. */
async function lookup(doc: Doc, env: SunatEnv) {
  if (env !== "prod" || !doc.series.toUpperCase().startsWith("F")) return null;
  return getStatusCdr({ ...credentials(doc), typeCode: typeCodeOf(doc.type), series: doc.series, number: doc.number });
}

/**
 * Envía o reconcilia un comprobante. Seguro ante concurrencia (bloqueo corto por documento) y
 * ante caídas: nunca marca rechazado un envío sin respuesta.
 */
export async function processDocument(id: string): Promise<string | null> {
  const env = currentEnv();
  const now = new Date();
  const claimed = await db.issuedDocument.updateMany({
    where: { id, status: { in: ["PENDING", "UNKNOWN"] }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) }
  });
  if (!claimed.count) return null;
  const doc = await loadDocument(id);
  if (!doc) return null;

  // Ambientes separados: lo emitido en beta jamás se envía a producción, ni al revés.
  if (doc.environment !== env) {
    await finish(doc.id, { status: "FAILED", nextAttemptAt: null, error: `Emitido en ${doc.environment === "prod" ? "producción" : "beta"}; el worker está en ${env === "prod" ? "producción" : "beta"} y no lo envía.` });
    return "FAILED";
  }
  if (doc.type === "NOTA_CREDITO" && doc.relatedDocument?.status !== "ISSUED") {
    await later(doc, "PENDING", "Esperando que SUNAT acepte el comprobante que se anula.", doc.sendAttempts + 1);
    return "PENDING";
  }

  // El XML se firma una sola vez y se guarda: un reenvío es idéntico byte a byte.
  let { xmlSigned } = doc;
  let built: BuiltUblDocument;
  try {
    built = build(doc);
    if (!xmlSigned) {
      const cert = loadPfxFile(process.env.SUNAT_CERT_PATH!, process.env.SUNAT_CERT_PASS || "");
      const signed = signUblXml(built.xml, cert);
      xmlSigned = signed.signedXml;
      const qrText = buildQrText({ ruc: credentials(doc).ruc, typeCode: built.typeCode, series: doc.series, paddedNumber: built.paddedNumber, taxAmount: built.taxAmount, payableAmount: built.payableAmount, issueDate: built.issueDate, customerDocType: built.customerDocType, customerDocNumber: built.customerDocNumber, hash: signed.hash });
      await db.issuedDocument.update({ where: { id: doc.id }, data: { xmlSigned, hash: signed.hash, qrText } });
    }
  } catch (error) {
    const certProblem = /pfx|pkcs|certific|ENOENT|password|mac/i.test(error instanceof Error ? error.message : "");
    await finish(doc.id, { status: "FAILED", nextAttemptAt: null, error: certProblem ? "No se pudo firmar: revisa el certificado digital (.pfx) y su contraseña." : `No se pudo generar el comprobante: ${error instanceof Error ? error.message : "error desconocido"}`.slice(0, 300) });
    return "FAILED";
  }

  const attempt = doc.sendAttempts + 1;
  try {
    // Envío previo sin respuesta: primero se pregunta a SUNAT si ya lo tiene.
    if (doc.status === "UNKNOWN") {
      const status = await lookup(doc, env);
      if (status?.cdr) { await fromCdr(doc, env, status.cdr, "Recuperado por consulta de CDR"); return "RECONCILED"; }
      if (status && !/no existe/i.test(status.statusMessage)) {
        await later(doc, "UNKNOWN", `SUNAT aún no confirma el envío (${status.statusCode} ${status.statusMessage}).`, attempt);
        return "UNKNOWN";
      }
      // Sin servicio de consulta (beta o boleta) o SUNAT dice que no existe: reenvío idéntico.
      // SUNAT no registra dos veces el mismo número; si ya lo tenía, responde 1033.
    }
    await db.issuedDocument.update({ where: { id: doc.id }, data: { sendAttempts: attempt, sentAt: doc.sentAt ?? new Date() } });
    const result = await sendBillToSunat({ env, ...credentials(doc), fileName: built.fileName, signedXml: xmlSigned });
    await fromCdr(doc, env, result);
    return result.accepted ? "ISSUED" : "REJECTED";
  } catch (error) {
    if (error instanceof SunatTransportError) {
      await later(doc, "UNKNOWN", `${error.message}. Se confirmará con SUNAT antes de reenviar.`, attempt);
      return "UNKNOWN";
    }
    if (error instanceof SunatFault) {
      const code = error.code ?? 0;
      if (code === 1033) {
        if (doc.sendAttempts > 0) {
          // Lo habíamos enviado antes y la respuesta se perdió: SUNAT ya lo tiene registrado.
          const status = await lookup(doc, env).catch(() => null);
          if (status?.cdr) { await fromCdr(doc, env, status.cdr, "Recuperado por consulta de CDR"); return "RECONCILED"; }
          await finish(doc.id, { status: "ISSUED", nextAttemptAt: null, error: null, cdrCode: "1033", providerReference: `SUNAT-${env.toUpperCase()}-REGISTRADO`, cdrDescription: "SUNAT ya tenía registrado este comprobante (enviado antes sin respuesta). Para boletas SUNAT no devuelve el CDR por consulta: verifícalo en «Consulta de validez» si hace falta." });
          return "RECONCILED";
        }
        await finish(doc.id, { status: "REVIEW", nextAttemptAt: null, error: "SUNAT ya tenía este número registrado con otros datos y este sistema no lo había enviado. Revisa que la serie no se use en otro sistema." });
        return "REVIEW";
      }
      if (code === 1032 || (code >= 2000 && code <= 3999)) {
        await finish(doc.id, { status: "REJECTED", nextAttemptAt: null, cdrCode: String(code), error: `${error.message}. Emite un documento nuevo.`.slice(0, 300) });
        return "REJECTED";
      }
      // SUNAT responde 401 de forma intermitente ante envíos seguidos (comprobado en beta): se
      // reintenta antes de concluir que la clave SOL está mal.
      if (TRANSIENT.has(code) || (code === 102 && attempt < 3)) {
        await later(doc, "PENDING", `${error.message}. Se reintentará automáticamente.`, attempt);
        return "PENDING";
      }
      await finish(doc.id, { status: "FAILED", nextAttemptAt: null, cdrCode: code ? String(code) : null, error: (code === 102 ? "Usuario o clave SOL incorrectos." : code === 111 ? "El usuario SOL no tiene perfil para emitir comprobantes." : error.message).slice(0, 300) });
      return "FAILED";
    }
    await later(doc, "UNKNOWN", `Error inesperado al enviar: ${error instanceof Error ? error.message : "desconocido"}`, attempt);
    return "UNKNOWN";
  }
}

/** Recorre la cola: documentos por enviar o por confirmar cuyo turno llegó. */
export async function sunatTick(limit = 10) {
  if (!sunatDirectConfigured()) return 0;
  const due = await db.issuedDocument.findMany({
    where: { environment: currentEnv(), status: { in: ["PENDING", "UNKNOWN"] }, type: { in: ["BOLETA", "FACTURA", "NOTA_CREDITO"] }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }] },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
    take: limit,
    select: { id: true }
  });
  for (const [index, { id }] of due.entries()) {
    // Pausa entre envíos: SUNAT rechaza con 401 las ráfagas de solicitudes.
    if (index) await new Promise(resolve => setTimeout(resolve, Number(process.env.SUNAT_SEND_GAP_MS ?? 2000)));
    await processDocument(id);
  }
  return due.length;
}
