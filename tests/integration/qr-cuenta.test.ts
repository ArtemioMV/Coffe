import { afterAll, describe, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { createGuestSession, guestAccount, guestAction } from "@/modules/cuentas/guest";
import { closeTable, openTable as reopenTable } from "@/modules/mesas/service";
import { expectStatus, key, openTable, user } from "./helpers";

afterAll(() => db.$disconnect());
describe("sesión QR de cuenta", () => {
  it("une a los clientes a la cuenta, limita avisos y expira al liberar", async () => {
    const waiter = await user("WAITER"), table = await openTable(waiter.id);
    const first = await createGuestSession(table.qrToken, key());
    const second = await createGuestSession(table.qrToken, key());
    expect((await guestAccount(first.token)).id).toBe((await guestAccount(second.token)).id);
    const actionKey = key();
    await guestAction(first.token, "call", actionKey);
    await guestAction(first.token, "call", actionKey);
    expect(await db.notification.count({ where: { userId: waiter.id, title: { contains: `Mesa ${table.name}: solicita al mozo` } } })).toBe(1);
    await closeTable(table.id, waiter);
    await expectStatus(guestAccount(first.token), 404);
  });

  it("conserva la verificación al volver a la carta y no la traslada a la visita siguiente", async () => {
    const waiter = await user("WAITER"), table = await openTable(waiter.id);
    const first = await createGuestSession(table.qrToken, key());
    await db.guestSession.updateMany({ where: { attention: { tableId: table.id } }, data: { verifiedAt: new Date() } });

    const resumed = await createGuestSession(table.qrToken, key(), first.token);
    expect(resumed).toEqual(first);
    expect((await guestAccount(resumed.token)).verified).toBe(true);

    await closeTable(table.id, waiter);
    await reopenTable(table.id, waiter);
    const next = await createGuestSession(table.qrToken, key(), first.token);
    expect(next.token).not.toBe(first.token);
    expect((await guestAccount(next.token)).verified).toBe(false);
  });
});
