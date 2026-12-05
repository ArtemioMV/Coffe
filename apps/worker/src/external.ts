import { db } from "@restaurant/database";
import { buildQrText, buildUblInvoice, type SunatSnapshot } from "./sunat/ubl";
import { loadPfxFile, signUblXml } from "./sunat/sign";
import { sendBillToSunat, type SunatEnv } from "./sunat/soap";

function isSunatDirectConfigured(): boolean {
  return Boolean(process.env.SUNAT_SOL_USER && process.env.SUNAT_SOL_PASS && process.env.SUNAT_CERT_PATH);
}

async function deliverDirectSunat(doc: {
  id: string;
  attentionId: string;
  series: string;
  number: number;
  type: string;
  createdAt: Date;
  snapshot: unknown;
}) {
  if (doc.type !== "BOLETA" && doc.type !== "FACTURA") {
    throw new Error(`Tipo de documento no soportado para SUNAT directo: ${doc.type}`);
  }
  const env: SunatEnv = process.env.SUNAT_ENV === "prod" ? "prod" : "beta";
  const snapshot = doc.snapshot as SunatSnapshot;
  const built = buildUblInvoice({
    type: doc.type,
    series: doc.series,
    number: doc.number,
    createdAt: doc.createdAt,
    snapshot,
    ubigeo: process.env.SUNAT_UBIGEO || "060101",
    localCode: process.env.SUNAT_LOCAL_CODE || "0000",
    department: process.env.SUNAT_DEPARTMENT || "CAJAMARCA",
    province: process.env.SUNAT_PROVINCE || "CAJAMARCA",
    district: process.env.SUNAT_DISTRICT || "CAJAMARCA"
  });

  let signedXml: string, hash: string;
  try {
    const cert = loadPfxFile(process.env.SUNAT_CERT_PATH!, process.env.SUNAT_CERT_PASS || "");
    ({ signedXml, hash } = signUblXml(built.xml, cert));
  } catch (err) {
    // Sin esto el documento quedaba PENDING para siempre y caja no veía por qué.
    await db.issuedDocument.update({
      where: { id: doc.id },
      data: { status: "FAILED", error: "No se pudo firmar el comprobante: revisa el certificado digital (.pfx) y su contraseña" }
    });
    throw err;
  }
  const qrText = buildQrText({
    ruc: snapshot.business.ruc.trim(),
    typeCode: built.typeCode,
    series: doc.series,
    paddedNumber: built.paddedNumber,
    taxAmount: built.taxAmount,
    payableAmount: built.payableAmount,
    issueDate: built.issueDate,
    customerDocType: built.customerDocType,
    customerDocNumber: built.customerDocNumber,
    hash
  });

  try {
    const result = await sendBillToSunat({
      env,
      ruc: snapshot.business.ruc.trim(),
      solUser: process.env.SUNAT_SOL_USER!,
      solPass: process.env.SUNAT_SOL_PASS!,
      fileName: built.fileName,
      signedXml
    });

    const summary = result.notes.length
      ? `${result.cdrDescription} (${result.notes.join("; ")})`.slice(0, 400)
      : result.cdrDescription.slice(0, 400);

    await db.issuedDocument.update({
      where: { id: doc.id },
      data: {
        status: result.accepted ? "ISSUED" : "REJECTED",
        providerReference: `SUNAT-${env.toUpperCase()}-CDR-${result.cdrCode}`,
        hash,
        qrText,
        cdrCode: result.cdrCode,
        cdrDescription: summary,
        xmlSigned: signedXml,
        cdrXml: result.cdrXml,
        error: result.accepted ? null : `SUNAT (${result.cdrCode}): ${summary}`.slice(0, 300)
      }
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 300) : "No se recibió confirmación de SUNAT";
    await db.issuedDocument.update({
      where: { id: doc.id },
      data: {
        status: "FAILED",
        hash,
        qrText,
        xmlSigned: signedXml,
        error: reason
      }
    });
    throw err;
  }
}

export async function deliverExternal(type: string, aggregateId: string, eventId: string, payload: unknown) {
  if (type === "fiscal.issue") {
    const doc = await db.issuedDocument.findUniqueOrThrow({ where: { id: aggregateId } });
    if (doc.status === "ISSUED") return;

    if (isSunatDirectConfigured()) {
      await deliverDirectSunat(doc);
      return;
    }

    if (!process.env.INVOICE_ENDPOINT || !process.env.INVOICE_API_TOKEN) {
      throw new Error("Facturación electrónica no configurada (define SUNAT_* o INVOICE_ENDPOINT)");
    }
    const endpoint = new URL(process.env.INVOICE_ENDPOINT);
    if (endpoint.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(endpoint.hostname)) {
      throw new Error("El proveedor fiscal requiere HTTPS");
    }
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.INVOICE_API_TOKEN}`,
          "Idempotency-Key": doc.id
        },
        body: JSON.stringify({
          document: {
            id: doc.id,
            type: doc.type,
            series: doc.series,
            number: doc.number,
            createdAt: doc.createdAt,
            ...(doc.snapshot as Record<string, unknown>)
          },
          accountId: doc.attentionId
        }),
        signal: AbortSignal.timeout(15000),
        redirect: "error"
      });
      if (!response.ok) throw new Error("El proveedor fiscal rechazó la solicitud HTTP");
      const result = (await response.json()) as { status?: string; providerReference?: string };
      if (!["ISSUED", "REJECTED"].includes(result.status || "") || (result.status === "ISSUED" && !result.providerReference)) {
        throw new Error("El proveedor no confirmó la emisión");
      }
      await db.issuedDocument.update({
        where: { id: doc.id },
        data: {
          status: result.status,
          providerReference: result.providerReference?.slice(0, 200),
          error: result.status === "REJECTED" ? "Documento rechazado por el proveedor" : null
        }
      });
    } catch {
      await db.issuedDocument.update({
        where: { id: doc.id },
        data: { status: "FAILED", error: "No se confirmó la emisión; revisa el proveedor antes de reintentar" }
      });
      throw new Error("Emisión fiscal sin confirmación");
    }
  }
  if (type === "print.send") {
    if (!process.env.PRINT_BRIDGE_URL || !process.env.PRINT_BRIDGE_TOKEN) {
      throw new Error("Agente de impresión no configurado");
    }
    const input = payload as { text?: string };
    const response = await fetch(process.env.PRINT_BRIDGE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.PRINT_BRIDGE_TOKEN}`,
        "Idempotency-Key": eventId
      },
      body: JSON.stringify({ text: input.text }),
      signal: AbortSignal.timeout(10000),
      redirect: "error"
    });
    if (!response.ok || !(await response.json() as { accepted?: boolean }).accepted) {
      throw new Error("El agente no confirmó la recepción de impresión");
    }
  }
}
