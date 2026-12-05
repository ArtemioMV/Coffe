import { db } from "@restaurant/database";
import { processDocument, sunatDirectConfigured } from "./sunat/process";

export async function deliverExternal(type: string, aggregateId: string, eventId: string, payload: unknown) {
  if (type === "fiscal.issue") {
    const doc = await db.issuedDocument.findUniqueOrThrow({ where: { id: aggregateId } });
    if (doc.status === "ISSUED") return;

    if (sunatDirectConfigured()) {
      // Primer envío inmediato. Si queda por enviar o por confirmar, sunatTick lo retoma con espera
      // progresiva; el evento no se reintenta para no duplicar caminos de envío.
      await processDocument(doc.id);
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
