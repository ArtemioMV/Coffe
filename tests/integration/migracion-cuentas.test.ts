import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { createOrder } from "@/modules/pedidos/service";
import { payOrder } from "@/modules/caja/service";
import { openShift } from "@/modules/caja/shifts";
import { key, openTable, orderBody, product, user } from "./helpers";

afterAll(() => db.$disconnect());
it("la migración reconoce una cuenta histórica saldada y conserva el pago", async () => {
  const waiter = await user("WAITER"), cashier = await user("CASHIER"), table = await openTable(waiter.id);
  const { order } = await createOrder(orderBody(table.qrToken, [await product("10.00")]), key(), undefined, waiter);
  await openShift({ opening: "0.00" }, key(), cashier);
  const payment = await payOrder(order.id, { amount: "10.00", method: "EFECTIVO" }, key(), cashier);
  const attention = await db.attention.findFirstOrThrow({ where: { tableId: table.id } });
  await db.attention.update({ where: { id: attention.id }, data: { status: "OPEN", paidAt: null } });
  const migration = readFileSync(resolve("packages/database/prisma/migrations/202611250005_paid_accounts/migration.sql"), "utf8");
  await db.$executeRawUnsafe(migration);
  expect((await db.attention.findUniqueOrThrow({ where: { id: attention.id } })).status).toBe("PAID");
  expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toFixed(2)).toBe("10.00");
});
