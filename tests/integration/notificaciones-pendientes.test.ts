import { afterAll, expect, it } from "vitest";
import { db } from "@restaurant/database";
import { notifications } from "@/modules/notificaciones/service";
import { key, user } from "./helpers";

afterAll(() => db.$disconnect());

it("conserva un aviso pendiente aunque existan cien avisos más recientes ya leídos", async () => {
  const waiter = await user("WAITER");
  const pending = await db.notification.create({ data: { eventId: key(), userId: waiter.id, title: "Plato pendiente de recoger", body: "" } });
  await db.notification.createMany({ data: Array.from({ length: 100 }, () => ({ eventId: key(), userId: waiter.id, title: "Aviso leído", body: "", readAt: new Date() })) });

  const result = await notifications(waiter.id);

  expect(result.some(notice => notice.id === pending.id)).toBe(true);
  expect(result.filter(notice => !notice.readAt && !notice.acknowledgedAt)).toHaveLength(1);
  expect(result.map(notice => notice.sequence)).toEqual(result.map(notice => notice.sequence).sort((a, b) => b - a));
});

it("recupera todos los pendientes y limita el historial resuelto sin incluir avisos ajenos", async () => {
  const waiter = await user("WAITER"), other = await user("WAITER");
  await db.notification.createMany({ data: Array.from({ length: 105 }, () => ({ eventId: key(), userId: waiter.id, title: "Pendiente", body: "" })) });
  await db.notification.createMany({ data: Array.from({ length: 110 }, () => ({ eventId: key(), userId: waiter.id, title: "Resuelto", body: "", acknowledgedAt: new Date() })) });
  await db.notification.create({ data: { eventId: key(), userId: other.id, title: "Aviso de otra mesa", body: "" } });

  const result = await notifications(waiter.id);

  expect(result.filter(notice => !notice.readAt && !notice.acknowledgedAt)).toHaveLength(105);
  expect(result.filter(notice => notice.acknowledgedAt)).toHaveLength(100);
  expect(result.every(notice => notice.userId === waiter.id)).toBe(true);
});
