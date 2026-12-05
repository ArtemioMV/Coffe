// Prueba de estructura contra el servicio BETA de SUNAT (no tiene valor tributario).
// Usa datos ficticios, un certificado autofirmado generado al vuelo y el usuario público MODDATOS.
// Uso: npx tsx scripts/sunat-beta.mts   — nunca usa variables de .env ni envía a producción.
import forge from "node-forge";
import { buildUblCreditNote, buildUblInvoice, type BuiltUblDocument, type SunatSnapshot } from "../apps/worker/src/sunat/ubl";
import { loadPfxBuffer, signUblXml } from "../apps/worker/src/sunat/sign";
import { sendBillToSunat, SunatFault } from "../apps/worker/src/sunat/soap";

const RUC = "20000000001";
function selfSigned() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ name: "commonName", value: "PRUEBA BETA" }, { name: "countryName", value: "PE" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const der = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "beta", { algorithm: "3des" })).getBytes();
  return loadPfxBuffer(Buffer.from(der, "binary"), "beta");
}

const base: SunatSnapshot = {
  currency: "PEN",
  business: { name: "EMPRESA DE PRUEBA S.A.C.", ruc: RUC, address: "AV. PRUEBA 123" },
  customer: { name: "", document: "" },
  taxRate: 0.18, taxableBase: "0", tax: "0", total: "59.00",
  items: [{ id: "P1", name: "Caldo verde", quantity: 1, unitPrice: "59.00" }]
};
const run = Date.now() % 90_000_000 + 1;
const cases: { name: string; build: () => BuiltUblDocument }[] = [
  { name: "Boleta sin documento del cliente", build: () => buildUblInvoice({ type: "BOLETA", series: "B001", number: run, createdAt: new Date(), snapshot: base }) },
  { name: "Boleta con DNI, recargo al consumo y propina", build: () => buildUblInvoice({ type: "BOLETA", series: "B001", number: run + 1, createdAt: new Date(), snapshot: { ...base, customer: { name: "CLIENTE PRUEBA", document: "12345678" }, total: "74.90", serviceCharge: "5.90", tip: "10.00" } }) },
  { name: "Factura con descuento", build: () => buildUblInvoice({ type: "FACTURA", series: "F001", number: run, createdAt: new Date(), snapshot: { ...base, customer: { name: "CLIENTE EMPRESA S.A.C.", document: "20100070970" }, items: [{ id: "P1", name: "Cuy frito", quantity: 2, unitPrice: "48.00" }, { id: "P2", name: "Chicha morada", quantity: 2, unitPrice: "7.00" }], discount: "10.00", total: "100.00" } }) },
  { name: "Nota de crédito de la factura", build: () => buildUblCreditNote({ series: "FC01", number: run, createdAt: new Date(), referenceType: "FACTURA", referenceSeries: "F001", referenceNumber: run, reasonCode: "01", reason: "Anulación de la operación", snapshot: { ...base, customer: { name: "CLIENTE EMPRESA S.A.C.", document: "20100070970" } } }) }
];

const cert = selfSigned();
let failures = 0;
for (const c of cases) {
  await new Promise(resolve => setTimeout(resolve, 3000)); // beta responde 401 a envíos muy seguidos
  const built = c.build();
  const { signedXml } = signUblXml(built.xml, cert);
  try {
    const result = await sendBillToSunat({ env: "beta", ruc: RUC, solUser: "MODDATOS", solPass: "MODDATOS", fileName: built.fileName, signedXml });
    console.log(`${result.accepted ? "ACEPTADO" : "RECHAZADO"} · ${c.name} · CDR ${result.cdrCode}: ${result.cdrDescription}${result.notes.length ? ` · Observaciones: ${result.notes.join(" | ")}` : ""}`);
    if (!result.accepted) failures++;
  } catch (error) {
    failures++;
    console.log(`ERROR · ${c.name} · ${error instanceof SunatFault ? `código ${error.code}: ${error.faultString}` : error instanceof Error ? error.message : error}`);
  }
}
process.exitCode = failures ? 1 : 0;
