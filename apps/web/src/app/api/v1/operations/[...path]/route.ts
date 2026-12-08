import { z } from "zod";
import { assert, body, checkOrigin, failure, HttpError, json } from "@/lib/http";
import { requireUser } from "@/modules/identidad/service";
import { managementData, saveMaster, reorderCategories } from "@/modules/operacion/management";
import { createPurchase, receivePurchase, produce } from "@/modules/inventario/operations";
import { settings, saveSettings } from "@/modules/configuracion/service";
import { saveAdvancedProduct, saveModifiers, exhaustProduct } from "@/modules/catalogo/advanced";
import { setDiscount, splitAccount } from "@/modules/caja/accounts";
import { saveTableLayout } from "@/modules/mesas/layout-service";
import { db } from "@restaurant/database";
import { createStaff, setPin } from "@/modules/identidad/staff";
import { operationalReports, reportCsv } from "@/modules/reportes/service";
import { documents, documentXml, issueCreditNote, issueDocument, retryDocument, integrationStatus } from "@/modules/caja/documents";
import { availablePrinters, createAgentToken, printersData, queueOrderPrint, retryJob, savePrinter, testPrint } from "@/modules/impresion/service";
import { undoItem } from "@/modules/pedidos/undo";
import { refundPayment } from "@/modules/caja/refunds";
import { documentSeries, financeData } from "@/modules/caja/finance-data";
import { physicalCount } from "@/modules/inventario/count";
import { setRequestArea, withRequest } from "@/lib/request-context";
import { apiArea } from "@/modules/identidad/permissions";
import { diagnostics, retryOutbox } from "@/modules/operacion/diagnostics";
import { redeemPoints } from "@/modules/caja/loyalty";
import { lookupDocument } from "@/modules/caja/document-lookup";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function route(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    const parts = (await context.params).path, path = parts.join("/"), method = request.method;
    if (method !== "GET") checkOrigin(request);
    setRequestArea(apiArea("operations", parts));
    const actor = await requireUser();
    if (path === "loyalty" && method === "GET") { assert(actor.role === "CUSTOMER", 403, "Solo clientes"); const config = (await settings()).data; return json({ points: actor.points, redemptionPoints: config.redemptionPoints, redemptionCents: config.redemptionCents }); }
    if (path === "categories/order" && method === "PUT") return json(await reorderCategories(await body(request), actor));
    if (path === "diagnostics" && method === "GET") return json(await diagnostics(actor));
    if (parts[0] === "outbox" && parts[2] === "retry" && method === "POST") return json(await retryOutbox(z.string().min(1).max(150).parse(parts[1]), actor));
    if (path === "audit" && method === "GET") { assert(actor.role === "ADMIN", 403, "Solo administración puede consultar auditoría"); return json({ entries: await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 }) }); }
    if (path === "integrations" && method === "GET") { assert(actor.role !== "CUSTOMER", 403, "Solo personal del local"); return json(integrationStatus()); }
    if (parts[0] === "items" && parts[2] === "undo" && method === "POST") return json(await undoItem(z.cuid().parse(parts[1]), z.object({ version: z.number().int().min(0) }).parse(await body(request)).version, actor));
    if (path === "count" && method === "POST") return json(await physicalCount(await body(request), request.headers.get("idempotency-key"), actor));
    if (path === "finance" && method === "GET") return json(await financeData(actor));
    if (path === "document-series" && method === "GET") return json(await documentSeries(actor));
    if (parts[0] === "lookup" && parts.length === 3 && method === "GET") { await rateLimit(request, "document-lookup", 30); return json(await lookupDocument(parts[1].toUpperCase(), parts[2], actor)); }
    if (parts[0] === "payments" && parts[2] === "refund" && method === "POST") return json(await refundPayment(z.cuid().parse(parts[1]), await body(request), request.headers.get("idempotency-key"), actor));
    if (path === "documents" && method === "GET") return json(await documents(actor));
    if (parts[0] === "documents" && parts[1] && (parts[2] === "xml" || parts[2] === "cdr") && method === "GET") {
      const file = await documentXml(z.cuid().parse(parts[1]), parts[2], actor);
      return new Response(file.content, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${file.fileName}"`, "Cache-Control": "no-store" } });
    }
    if (parts[0] === "documents" && parts[2] === "retry" && method === "POST") return json(await retryDocument(z.cuid().parse(parts[1]), actor));
    if (parts[0] === "documents" && parts[2] === "credit-note" && method === "POST") return json(await issueCreditNote(z.cuid().parse(parts[1]), await body(request), request.headers.get("idempotency-key"), actor), 201);
    if (parts[0] === "print" && parts[1] && method === "POST") return json(await queueOrderPrint(z.cuid().parse(parts[1]), await body(request), request.headers.get("idempotency-key"), actor), 201);
    if (path === "printers" && method === "GET") return json(await printersData(actor));
    if (path === "printers/available" && method === "GET") return json(await availablePrinters(actor));
    if (path === "printers" && method === "POST") return json(await savePrinter(await body(request), actor));
    if (path === "printers/agent-token" && method === "POST") return json(await createAgentToken(actor), 201);
    if (parts[0] === "printers" && parts[2] === "test" && method === "POST") return json(await testPrint(z.cuid().parse(parts[1]), actor), 201);
    if (parts[0] === "print-jobs" && parts[2] === "retry" && method === "POST") return json(await retryJob(z.cuid().parse(parts[1]), actor));
    if (["reports", "reports.csv"].includes(path) && method === "GET") {
      const url = new URL(request.url);
      const report = await operationalReports({ from: url.searchParams.get("from"), to: url.searchParams.get("to") }, actor);
      if (path.endsWith(".csv")) return new Response(reportCsv(report.rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=reportes.csv", "Cache-Control": "no-store" } });
      return json(report);
    }
    if (path === "stations" && method === "GET") { assert(actor.role !== "CUSTOMER", 403, "Solo personal del local"); return json({ stations: await db.kitchenStation.findMany({ where: { active: true } }) }); }
    if (path === "staff" && method === "POST") return json(await createStaff(await body(request), actor), 201);
    if (parts[0] === "staff" && parts[2] === "pin" && method === "POST") return json(await setPin(z.cuid().parse(parts[1]), await body(request), actor));
    if (path === "metadata" && method === "GET") return json(await managementData(actor));
    if (path === "settings" && method === "GET") { assert(actor.role === "ADMIN", 403, "Solo administración"); return json(await settings()); }
    if (path === "settings" && method === "PUT") return json(await saveSettings(await body(request), actor));
    if (parts[0] === "master" && parts.length === 2 && method === "POST") return json(await saveMaster(parts[1], await body(request), actor, request.headers.get("idempotency-key")));
    if (path === "purchases" && method === "POST") return json(await createPurchase(await body(request), request.headers.get("idempotency-key"), actor), 201);
    if (parts[0] === "purchases" && parts[2] === "receive" && method === "POST") return json(await receivePurchase(z.cuid().parse(parts[1]), await body(request), request.headers.get("idempotency-key"), actor));
    if (path === "production" && method === "POST") return json(await produce(await body(request), request.headers.get("idempotency-key"), actor), 201);
    if (path === "layout" && method === "PUT") return json(await saveTableLayout(await body(request), actor));
    if (parts[0] === "products" && method === "PUT") {
      const id = z.cuid().parse(parts[1]);
      return json(await (parts[2] === "modifiers" ? saveModifiers : saveAdvancedProduct)(id, await body(request), actor));
    }
    if (parts[0] === "products" && parts[2] === "availability" && method === "POST") return json(await exhaustProduct(z.cuid().parse(parts[1]), await body(request), actor));
    if (parts[0] === "accounts" && method === "POST") {
      const id = z.cuid().parse(parts[1]);
      if (parts[2] === "redeem") return json(await redeemPoints(id, await body(request), request.headers.get("idempotency-key"), actor));
      if (parts[2] === "discount") return json(await setDiscount(id, await body(request), actor));
      if (parts[2] === "split") return json(await splitAccount(id, await body(request), actor));
      if (parts[2] === "document") return json(await issueDocument(id, await body(request), request.headers.get("idempotency-key"), actor), 201);
    }
    throw new HttpError(404, "Ruta no encontrada");
  } catch (error) { return failure(error); }
}
const handled = (request: Request, context: { params: Promise<{ path: string[] }> }) => withRequest(request, () => route(request, context));
export { handled as GET, handled as POST, handled as PUT };
