import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { db } from "@restaurant/database";
import { changeOrder, createOrder } from "@/modules/pedidos/service";
import { authenticateAgent, claimJobs, createAgentToken, MAX_ATTEMPTS, queueOrderPrint, reportJob, retryJob, savePrinter, testPrint } from "@/modules/impresion/service";
import { expectStatus, key, openTable, orderBody, product, user } from "./helpers";

type Actor = Awaited<ReturnType<typeof user>>;
let admin: Actor, waiter: Actor, kitchen: Actor;
const created: string[] = [];
const unique = () => randomBytes(4).toString("hex");

async function printer(input: Record<string, unknown>) {
  const p = await savePrinter({ name: `Impresora ${unique()}`, host: "192.168.1.50", width: 80, ...input }, admin);
  created.push(p.id);
  return p;
}

/** Pide trabajos hasta tomar el buscado (otras pruebas en paralelo también generan comandas) y responde los ajenos. */
async function claim(jobId: string) {
  for (let round = 0; round < 20; round++) {
    const jobs = await claimJobs(undefined, 0);
    const mine = jobs.find(j => j.id === jobId);
    for (const other of jobs.filter(j => j.id !== jobId)) await reportJob(other.id, { ok: true });
    if (mine) return mine;
  }
  throw new Error("El trabajo no llegó al agente");
}

beforeAll(async () => {
  [admin, waiter, kitchen] = await Promise.all([user("ADMIN"), user("WAITER"), user("KITCHEN")]);
  for (const [code, name] of [["KITCHEN", "Cocina"], ["BAR", "Barra"]]) await db.kitchenStation.upsert({ where: { code }, create: { code, name }, update: {} });
  await createAgentToken(admin);
});
// Las impresoras de esta prueba no deben seguir imprimiendo las comandas de otras pruebas.
afterAll(async () => {
  await db.printer.updateMany({ where: { id: { in: created } }, data: { active: false } });
  await db.$disconnect();
});

describe("impresoras configurables", () => {
  it("solo acepta IP de la red del local y nombres únicos", async () => {
    await expect(savePrinter({ name: `Pública ${unique()}`, host: "8.8.8.8", width: 80 }, admin)).rejects.toThrow();
    const p = await printer({ stations: ["KITCHEN"] });
    await expectStatus(savePrinter({ name: p.name.toUpperCase(), host: "192.168.1.51", width: 58 }, admin), 409);
    await expectStatus(savePrinter({ name: `Otra ${unique()}`, host: "192.168.1.52", width: 80 }, waiter), 403);
    await expectStatus(savePrinter({ name: `Sin estación ${unique()}`, host: "192.168.1.53", width: 80, stations: ["NO-EXISTE"] }, admin), 422);
  });

  it("imprime sola la comanda de cada estación al confirmar, nunca un pedido por confirmar", async () => {
    const kitchenPrinter = await printer({ stations: ["KITCHEN"], width: 58 });
    const barPrinter = await printer({ stations: ["BAR"] });
    const table = await openTable(waiter.id);
    const food = await product("20.00"), drink = await product("6.00");
    await db.product.update({ where: { id: drink.id }, data: { station: "BAR" } });

    // Pedido por QR: aún no va a cocina, así que no se imprime nada.
    const { order } = await createOrder(orderBody(table.qrToken, [food, drink]), key());
    expect(await db.printJob.count({ where: { orderId: order.id } })).toBe(0);

    await changeOrder(order.id, "confirm", order.version, "", waiter);
    // (Otras impresoras de cocina de esta misma prueba también reciben su copia: se miran solo las dos de este caso.)
    const jobs = await db.printJob.findMany({ where: { orderId: order.id, printerId: { in: [kitchenPrinter.id, barPrinter.id] } } });
    expect(jobs.map(j => j.printerId).sort()).toEqual([kitchenPrinter.id, barPrinter.id].sort());
    const forKitchen = jobs.find(j => j.printerId === kitchenPrinter.id)!;
    expect(forKitchen.text).toContain(food.name);
    expect(forKitchen.text).not.toContain(drink.name);
    expect(forKitchen.text).toContain("COMANDA - COCINA");
    expect(forKitchen.text.split("\n").every(l => l.replace(/^## /, "").length <= 32)).toBe(true);

    // El mozo que toma el pedido lo manda directo a cocina: también se imprime.
    const direct = await createOrder(orderBody(table.qrToken, [food]), key(), undefined, waiter);
    expect(await db.printJob.count({ where: { orderId: direct.order.id, printerId: kitchenPrinter.id } })).toBe(1);
  });

  it("el agente toma, imprime y confirma; con fallos reintenta y al tercero avisa", async () => {
    const p = await printer({ stations: [], documents: [] });
    await testPrint(p.id, admin);
    const job = await db.printJob.findFirstOrThrow({ where: { printerId: p.id, kind: "prueba" } });
    const taken = await claim(job.id);
    expect(taken).toMatchObject({ host: "192.168.1.50", port: 9100, width: 80 });
    expect(taken.text).toContain("PRUEBA DE IMPRESION");
    await reportJob(job.id, { ok: true });
    expect((await db.printJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PRINTED");
    await expectStatus(reportJob(job.id, { ok: true }), 409);

    await testPrint(p.id, admin);
    const failing = await db.printJob.findFirstOrThrow({ where: { printerId: p.id, status: "PENDING" } });
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await claim(failing.id);
      await reportJob(failing.id, { ok: false, error: "Sin conexión con la impresora 192.168.1.50:9100" });
    }
    const failed = await db.printJob.findUniqueOrThrow({ where: { id: failing.id } });
    expect(failed).toMatchObject({ status: "FAILED", attempts: MAX_ATTEMPTS });
    const notice = await db.outboxEvent.findFirstOrThrow({ where: { type: "print.failed", aggregateId: failing.id } });
    expect((await db.notification.findMany({ where: { eventId: notice.id } })).map(n => n.userId)).toEqual(expect.arrayContaining([admin.id]));

    await retryJob(failing.id, admin);
    expect(await db.printJob.findUniqueOrThrow({ where: { id: failing.id } })).toMatchObject({ status: "PENDING", attempts: 0 });
    await claim(failing.id);
    await reportJob(failing.id, { ok: true });
  });

  it("un trabajo que el agente tomó y nunca respondió vuelve a la cola", async () => {
    const p = await printer({});
    await testPrint(p.id, admin);
    const job = await db.printJob.findFirstOrThrow({ where: { printerId: p.id } });
    const first = await claim(job.id);
    await db.printJob.update({ where: { id: job.id }, data: { leasedUntil: new Date(Date.now() - 1000) } });
    await expectStatus(reportJob(job.id, { ok: true, lease: first.lease }), 409);
    const again = await claim(job.id);
    expect(again.id).toBe(job.id);
    expect((await db.printJob.findUniqueOrThrow({ where: { id: job.id } })).attempts).toBe(2);
    await expectStatus(reportJob(job.id, { ok: false, lease: first.lease }), 409);
    await reportJob(job.id, { ok: true, lease: again.lease });
  });

  it("desactivar una impresora cancela lo que tenía en cola", async () => {
    const p = await printer({});
    await testPrint(p.id, admin);
    await savePrinter({ id: p.id, version: p.version, name: p.name, host: p.host, width: 80, active: false }, admin);
    expect(await db.printJob.findFirstOrThrow({ where: { printerId: p.id } })).toMatchObject({ status: "FAILED", error: "Impresora desactivada" });
    await expectStatus(testPrint(p.id, admin), 404);
  });

  it("precuenta a la impresora de caja, una sola vez con la misma clave", async () => {
    const table = await openTable(waiter.id);
    const { order } = await createOrder(orderBody(table.qrToken, [await product("12.00")]), key(), undefined, waiter);
    const cash = await printer({ documents: ["precuenta"] });
    const requestKey = key();
    const first = await queueOrderPrint(order.id, { type: "precuenta" }, requestKey, waiter);
    await queueOrderPrint(order.id, { type: "precuenta" }, requestKey, waiter);
    expect(first.printers).toContain(cash.name);
    const jobs = await db.printJob.findMany({ where: { orderId: order.id, kind: "precuenta" } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].text).toContain("PRECUENTA");
    expect(jobs[0].text).toContain("S/ 12.00");
    // Cocina no imprime documentos de caja.
    await expectStatus(queueOrderPrint(order.id, { type: "precuenta" }, key(), kitchen), 403);
  });

  it("la clave del agente se valida y una nueva invalida la anterior", async () => {
    const { token } = await createAgentToken(admin);
    const request = (value: string) => new Request("http://localhost/api/v1/print-agent/jobs/claim", { method: "POST", headers: { Authorization: `Bearer ${value}` } });
    await authenticateAgent(request(token));
    await expectStatus(authenticateAgent(request("otra-clave")), 401);
    await expectStatus(authenticateAgent(new Request("http://localhost/x", { method: "POST" })), 401);
    await createAgentToken(admin);
    await expectStatus(authenticateAgent(request(token)), 401);
    await expectStatus(createAgentToken(waiter), 403);
  });
});
