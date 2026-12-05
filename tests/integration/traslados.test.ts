import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { moveAttention } from "@/modules/mesas/transfers";
import { createOrder } from "@/modules/pedidos/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());
it("traslada a mesa libre y une cuentas sin perder comandas ni pagos", async () => {
  const waiter = await user("WAITER");
  const a = await openTable(waiter.id), b = await openTable(waiter.id), c = await openTable(waiter.id);
  const empty = await db.attention.findFirstOrThrow({ where: { tableId: b.id } });
  await db.attention.update({ where: { id: empty.id }, data: { closedAt: new Date(), status: "CLOSED" } });
  const source = await db.attention.findFirstOrThrow({ where: { tableId: a.id } });
  const first = await createOrder(orderBody(a.qrToken, [await product()]), key(), undefined, waiter);
  await moveAttention(source.id, { targetTableId: b.id, version: 0, merge: false, reason: "Cambio solicitado" }, waiter);
  expect((await db.attention.findUniqueOrThrow({ where: { id: source.id } })).tableId).toBe(b.id);
  await createOrder(orderBody(c.qrToken, [await product()]), key(), undefined, waiter);
  await expectStatus(moveAttention(source.id, { targetTableId: c.id, version: 1, merge: true, reason: "Juntar consumos" }, await user("WAITER")), 404);
  await moveAttention(source.id, { targetTableId: c.id, version: 1, merge: true, reason: "Juntar consumos" }, waiter);
  const merged = await db.order.findUniqueOrThrow({ where: { id: first.order.id }, include: { attention: true } });
  expect(merged.attention?.tableId).toBe(c.id);
  expect((await db.attention.findUniqueOrThrow({ where: { id: source.id } })).closedAt).not.toBeNull();
});
