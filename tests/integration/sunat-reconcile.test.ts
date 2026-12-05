import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import forge from "node-forge";
import JSZip from "jszip";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db } from "@restaurant/database";
import { processDocument, sunatTick } from "../../apps/worker/src/sunat/process";
import { issueCreditNote } from "@/modules/caja/documents";
import { expectStatus, key, user } from "./helpers";

/*
 * Envío y reconciliación con SUNAT simulando sus respuestas (fetch falso) sobre PostgreSQL real.
 * Lo que se verifica: una respuesta perdida nunca deja el comprobante como rechazado; el reenvío es
 * idéntico; los duplicados (1033) se reconcilian; los ambientes no se mezclan; dos procesos no
 * envían el mismo comprobante a la vez.
 */

const dir = mkdtempSync(join(tmpdir(), "sunat-test-"));
const password = "clave-de-prueba";

function createPfx() {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: "commonName", value: "Prueba" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary");
}

async function cdrResponse(code: string, description = "La Boleta ha sido aceptada") {
  const zip = new JSZip();
  zip.file("R-cdr.xml", `<ar:ApplicationResponse xmlns:ar="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"><cac:DocumentResponse><cac:Response><cbc:ResponseCode>${code}</cbc:ResponseCode><cbc:Description>${description}</cbc:Description></cac:Response></cac:DocumentResponse></ar:ApplicationResponse>`);
  const content = await zip.generateAsync({ type: "base64" });
  return new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><br:sendBillResponse xmlns:br="http://service.sunat.gob.pe"><applicationResponse>${content}</applicationResponse></br:sendBillResponse></soap:Body></soap:Envelope>`, { status: 200 });
}
const fault = (code: string, message: string) =>
  new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap-env:Client.${code}</faultcode><faultstring>${message}</faultstring></soap:Fault></soap:Body></soap:Envelope>`, { status: 500 });
const timeout = () => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); };

const snapshot = {
  currency: "PEN",
  business: { name: "LA POSADA DE PRUEBA S.A.C.", ruc: "20123456789", address: "Jr. Prueba 123, Cajamarca" },
  customer: { name: "", document: "" },
  taxRate: 0.18, taxableBase: "50.00", tax: "9.00", discount: "0.00", serviceCharge: "0.00", tip: "0.00", total: "59.00",
  items: [{ id: "i1", name: "Caldo verde", quantity: 1, unitPrice: "59.00" }]
};
let number = 0;
async function newDocument(data: Partial<{ type: string; series: string; environment: string; status: string; relatedDocumentId: string }> = {}) {
  return db.issuedDocument.create({ data: { attentionId: "sin-cuenta", series: data.series ?? "B999", number: ++number, type: data.type ?? "BOLETA", total: "59.00", snapshot, environment: data.environment ?? "beta", status: data.status ?? "PENDING", relatedDocumentId: data.relatedDocumentId } });
}
const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => {
  const certPath = join(dir, "certificado.pfx");
  writeFileSync(certPath, createPfx());
  Object.assign(process.env, { SUNAT_ENV: "beta", SUNAT_SOL_USER: "MODDATOS", SUNAT_SOL_PASS: "MODDATOS", SUNAT_CERT_PATH: certPath, SUNAT_CERT_PASS: password });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => fetchMock.mockReset());
afterAll(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe("SUNAT: envío y reconciliación", () => {
  it("acepta con CDR 0 y guarda XML firmado, CDR, hash y QR", async () => {
    fetchMock.mockImplementationOnce(() => cdrResponse("0"));
    const doc = await newDocument();
    expect(await processDocument(doc.id)).toBe("ISSUED");
    const saved = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(saved).toMatchObject({ status: "ISSUED", cdrCode: "0", sendAttempts: 1, lockedUntil: null });
    expect(saved.xmlSigned).toContain("<ds:Signature");
    expect(saved.cdrXml).toContain("ResponseCode");
    expect(saved.qrText).toContain("|03|B999|");
  });

  it("sin respuesta (timeout) queda POR CONFIRMAR, nunca rechazado; el reenvío es idéntico y 1033 lo reconcilia como aceptado", async () => {
    fetchMock.mockImplementationOnce(timeout);
    const doc = await newDocument();
    expect(await processDocument(doc.id)).toBe("UNKNOWN");
    const pending = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(pending.status).toBe("UNKNOWN");
    expect(pending.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    expect(pending.error).toMatch(/no respondió a tiempo/);

    // Antes de su turno, la cola no lo toca.
    expect(await sunatTick()).toBe(0);
    await db.issuedDocument.update({ where: { id: doc.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    fetchMock.mockImplementationOnce(() => fault("1033", "El comprobante fue registrado previamente con otros datos"));
    expect(await sunatTick()).toBe(1);
    const done = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(done.status).toBe("ISSUED");
    expect(done.cdrDescription).toMatch(/ya tenía registrado/);
    expect(done.xmlSigned).toBe(pending.xmlSigned);
    expect(done.sendAttempts).toBe(2);
  });

  it("1033 en el primer envío (número usado por otro sistema) queda para revisión, no como emitido", async () => {
    fetchMock.mockImplementationOnce(() => fault("1033", "El comprobante fue registrado previamente con otros datos"));
    const doc = await newDocument();
    expect(await processDocument(doc.id)).toBe("REVIEW");
  });

  it("servicio de SUNAT caído (0109) se reintenta con espera progresiva", async () => {
    fetchMock.mockImplementation(() => fault("0109", "El servicio de autenticación no está disponible"));
    const doc = await newDocument();
    expect(await processDocument(doc.id)).toBe("PENDING");
    const first = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    await db.issuedDocument.update({ where: { id: doc.id }, data: { nextAttemptAt: null } });
    expect(await processDocument(doc.id)).toBe("PENDING");
    const second = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    const wait = (d: typeof first) => d.nextAttemptAt!.getTime() - Date.now();
    expect(wait(second)).toBeGreaterThan(wait(first));
  });

  it("CDR de rechazo (2000–3999) y 1032 son definitivos", async () => {
    fetchMock.mockImplementationOnce(() => cdrResponse("2800", "El dato ingresado en el tipo de documento de identidad del receptor no esta permitido"));
    const a = await newDocument();
    expect(await processDocument(a.id)).toBe("REJECTED");
    fetchMock.mockImplementationOnce(() => fault("1032", "El comprobante ya esta informado y se encuentra con estado anulado o rechazado"));
    const b = await newDocument();
    expect(await processDocument(b.id)).toBe("REJECTED");
    expect((await db.issuedDocument.findUniqueOrThrow({ where: { id: b.id } })).error).toMatch(/Emite un documento nuevo/);
  });

  it("un 401 se reintenta (SUNAT lo da de forma intermitente) y al tercero se informa la clave SOL", async () => {
    fetchMock.mockImplementation(async () => new Response("Unauthorized", { status: 401 }));
    const doc = await newDocument();
    expect(await processDocument(doc.id)).toBe("PENDING");
    await db.issuedDocument.update({ where: { id: doc.id }, data: { nextAttemptAt: null } });
    expect(await processDocument(doc.id)).toBe("PENDING");
    await db.issuedDocument.update({ where: { id: doc.id }, data: { nextAttemptAt: null } });
    expect(await processDocument(doc.id)).toBe("FAILED");
    const saved = await db.issuedDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(saved).toMatchObject({ error: "Usuario o clave SOL incorrectos.", nextAttemptAt: null });
  });

  it("un documento emitido en otro ambiente no se envía", async () => {
    const doc = await newDocument({ environment: "prod" });
    expect(await processDocument(doc.id)).toBe("FAILED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("dos procesos a la vez envían el comprobante una sola vez", async () => {
    let release!: () => void;
    fetchMock.mockImplementation(() => new Promise(resolve => { release = () => resolve(cdrResponse("0")); }).then(r => r as Response));
    const doc = await newDocument();
    const first = processDocument(doc.id);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(await processDocument(doc.id)).toBeNull();
    release();
    expect(await first).toBe("ISSUED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("la nota de crédito espera a que el comprobante esté aceptado y luego se envía como CreditNote", async () => {
    const original = await newDocument({ status: "PENDING" });
    const note = await newDocument({ type: "NOTA_CREDITO", series: "BC99", relatedDocumentId: original.id });
    expect(await processDocument(note.id)).toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();

    await db.issuedDocument.update({ where: { id: original.id }, data: { status: "ISSUED" } });
    await db.issuedDocument.update({ where: { id: note.id }, data: { nextAttemptAt: null } });
    let body = "";
    fetchMock.mockImplementationOnce(async (_url, init) => { body = String(init?.body); return cdrResponse("0", "La Nota de Credito ha sido aceptada"); });
    expect(await processDocument(note.id)).toBe("ISSUED");
    const zipped = body.match(/<contentFile>([^<]+)<\/contentFile>/)![1];
    const xml = await Object.values((await JSZip.loadAsync(Buffer.from(zipped, "base64"))).files)[0].async("string");
    expect(xml).toContain("<CreditNote");
    expect(xml).toContain(`<cbc:ReferenceID>B999-${String(original.number).padStart(8, "0")}</cbc:ReferenceID>`);
    expect(body).toContain(`<fileName>20123456789-07-BC99-`);
  });
});

describe("Nota de crédito y ambientes", () => {
  it("un comprobante de beta no se anula en producción, y no se gasta el correlativo", async () => {
    const admin = await user("ADMIN");
    const original = await newDocument({ environment: "beta", status: "ISSUED" });
    const series = await db.documentSeries.create({ data: { type: "NOTA_CREDITO", series: `BN${String(Date.now()).slice(-2)}` } });
    process.env.SUNAT_ENV = "prod";
    try {
      await expectStatus(issueCreditNote(original.id, { seriesId: series.id, reasonCode: "01", reason: "Anulación de prueba" }, key(), admin), 409);
    } finally { process.env.SUNAT_ENV = "beta"; }
    expect((await db.documentSeries.findUniqueOrThrow({ where: { id: series.id } })).sequence).toBe(0);
    expect(await db.issuedDocument.count({ where: { relatedDocumentId: original.id } })).toBe(0);
  });
});
