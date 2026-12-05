import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { issueDocument } from "@/modules/caja/documents";
import { refundPayment } from "@/modules/caja/refunds";
import { payOrder } from "@/modules/caja/service";
import { openShift } from "@/modules/caja/shifts";
import { closeTable } from "@/modules/mesas/service";
import { changeOrder, createOrder } from "@/modules/pedidos/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());

it.each(["5.00", "20.00"])("bloquea emitir una cuenta cerrada con S/ %s pendientes tras reembolso y permite emitir al recobrar", async amount => {
  const admin = await user("ADMIN"), waiter = await user("WAITER"), table = await openTable(waiter.id);
  let { order } = await createOrder(orderBody(table.qrToken, [await product("20.00")]), key(), undefined, waiter);
  await openShift({ opening: "0.00" }, key(), admin);
  const payment = await payOrder(order.id, { amount: "20.00", method: "EFECTIVO" }, key(), admin);
  for (const action of ["prepare", "ready", "deliver"]) {
    order = await changeOrder(order.id, action, order.version, "", admin);
  }
  await closeTable(table.id, waiter);
  await refundPayment(payment.id, { amount, reason: "Corregir medio de pago", reduceCharge: false }, key(), admin);
  expect((await db.attention.findUniqueOrThrow({ where: { id: order.attentionId! } })).status).toBe("CLOSED");
  const series = await db.documentSeries.create({ data: { type: "TICKET", series: `T${key().slice(-8).toUpperCase()}` } });
  const input = { type: "TICKET", seriesId: series.id }, requestKey = key();

  await expectStatus(issueDocument(order.attentionId!, input, requestKey, admin), 409);
  expect(await db.issuedDocument.count({ where: { attentionId: order.attentionId! } })).toBe(0);
  expect((await db.documentSeries.findUniqueOrThrow({ where: { id: series.id } })).sequence).toBe(0);

  await payOrder(order.id, { amount, method: "EFECTIVO" }, key(), admin);
  const issued = await issueDocument(order.attentionId!, input, requestKey, admin);
  await issueDocument(order.attentionId!, input, requestKey, admin);
  expect(issued.status).toBe("INTERNAL");
  expect((await db.issuedDocument.findUniqueOrThrow({ where: { id: issued.id } })).total.toFixed(2)).toBe("20.00");
  expect(await db.issuedDocument.count({ where: { attentionId: order.attentionId! } })).toBe(1);
  expect((await db.documentSeries.findUniqueOrThrow({ where: { id: series.id } })).sequence).toBe(1);
});
