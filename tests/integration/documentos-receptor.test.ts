import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@restaurant/database";
import { issueDocument } from "@/modules/caja/documents";
import { payOrder } from "@/modules/caja/service";
import { openShift } from "@/modules/caja/shifts";
import { createOrder } from "@/modules/pedidos/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

// Facturación configurada (proveedor externo simulado) y emisor con datos reales de forma.
beforeAll(() => {
  vi.stubEnv("INVOICE_ENDPOINT", "https://facturacion.invalid/emitir");
  vi.stubEnv("INVOICE_API_TOKEN", "token-de-prueba");
  vi.stubEnv("BUSINESS_NAME", "Restaurante de Prueba SAC");
  vi.stubEnv("BUSINESS_RUC", "20100066603");
  vi.stubEnv("BUSINESS_ADDRESS", "Jr. Prueba 123, Cajamarca");
});
afterAll(async () => { vi.unstubAllEnvs(); await db.$disconnect(); });

async function paidAccount(price: string) {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product(price)]), key(), undefined, waiter);
  await openShift({ opening: "0.00" }, key(), admin);
  await payOrder(order.id, { amount: price, method: "EFECTIVO" }, key(), admin);
  return { admin, attentionId: order.attentionId! };
}
const series = (type: "TICKET" | "BOLETA" | "FACTURA") =>
  db.documentSeries.create({ data: { type, series: `${type[0]}${key().slice(-8).toUpperCase()}` } });

it("un ticket interno no impide emitir después la boleta que pide el cliente", async () => {
  const { admin, attentionId } = await paidAccount("30.00");
  await issueDocument(attentionId, { type: "TICKET", seriesId: (await series("TICKET")).id }, key(), admin);
  // Un segundo ticket sí se rechaza: un documento interno por cuenta.
  await expectStatus(issueDocument(attentionId, { type: "TICKET", seriesId: (await series("TICKET")).id }, key(), admin), 409);
  const boleta = await issueDocument(attentionId, { type: "BOLETA", seriesId: (await series("BOLETA")).id }, key(), admin);
  expect(boleta.status).toBe("PENDING");
  // Y no se emiten dos comprobantes fiscales para la misma cuenta.
  await expectStatus(issueDocument(attentionId, { type: "FACTURA", seriesId: (await series("FACTURA")).id, customerDocument: "20100066603", customerName: "Cliente SAC" }, key(), admin), 409);
});

it("rechaza un receptor inválido antes de gastar el correlativo", async () => {
  const { admin, attentionId } = await paidAccount("750.00");
  const factura = await series("FACTURA"), boleta = await series("BOLETA");
  await expectStatus(issueDocument(attentionId, { type: "FACTURA", seriesId: factura.id, customerDocument: "20100066604", customerName: "Cliente SAC" }, key(), admin), 422);
  await expectStatus(issueDocument(attentionId, { type: "BOLETA", seriesId: boleta.id }, key(), admin), 422);
  expect((await db.documentSeries.findUniqueOrThrow({ where: { id: factura.id } })).sequence).toBe(0);
  expect((await db.documentSeries.findUniqueOrThrow({ where: { id: boleta.id } })).sequence).toBe(0);
  const ok = await issueDocument(attentionId, { type: "BOLETA", seriesId: boleta.id, customerDocument: "12345678", customerName: "Ana Pérez" }, key(), admin);
  expect(ok.status).toBe("PENDING");
});
