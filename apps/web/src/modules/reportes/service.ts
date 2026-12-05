import { db, Prisma } from "@restaurant/database";
import { z } from "zod";
import { cents, decimal } from "@restaurant/contracts";
import { assert } from "@/lib/http";
import { type Actor } from "@/lib/actor";

export async function operationalReports(input: unknown, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "CASHIER"].includes(actor.role), 403, "No tienes permiso para reportes");
  const data = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(input);
  const from = new Date(`${data.from}T05:00:00Z`), until = new Date(new Date(`${data.to}T05:00:00Z`).getTime() + 86400000);
  assert(Number.isFinite(from.getTime()) && Number.isFinite(until.getTime()) && until > from && until.getTime() - from.getTime() <= 93 * 86400000, 422, "Elige un rango válido de hasta 93 días");
  const range = { gte: from, lt: until };
  const [orders, payments, accounts, shifts, ingredients, purchases, movements, alerts, refunds] = await Promise.all([
    db.order.findMany({ where: { createdAt: range }, include: { items: { include: { product: { include: { category: true } } } }, history: true, attention: { include: { waiter: { select: { id: true, name: true } } } } } }),
    db.payment.findMany({ where: { createdAt: range } }), db.attention.findMany({ where: { openedAt: range } }),
    db.cashShift.findMany({ where: { openedAt: range }, omit: { idempotencyKey: true } }), db.ingredient.findMany({ where: { active: true } }),
    db.purchase.findMany({ where: { createdAt: range }, include: { supplier: true, lines: true } }), db.stockMovement.findMany({ where: { createdAt: range } }),
    db.operationalAlert.findMany({ where: { resolvedAt: null }, take: 100, orderBy: { createdAt: "desc" } }), db.refund.findMany({ where: { createdAt: range }, include: { payment: true } })
  ]);
  const aggregates = new Map<string, { dimension: string; name: string; count: number; revenue: number; cost: number }>();
  function add(dimension: string, name: string, count: number, revenue: number, cost = 0) {
    const key = `${dimension}:${name}`, old = aggregates.get(key) ?? { dimension, name, count: 0, revenue: 0, cost: 0 };
    old.count += count; old.revenue += revenue; old.cost += cost; aggregates.set(key, old);
  }
  const validation: number[] = [], preparation: number[] = [], service: number[] = [], collection: number[] = [];
  for (const order of orders) {
    const confirmed = order.history.find(h => h.status === "PENDING");
    if (confirmed) validation.push(Math.max(0, (confirmed.createdAt.getTime() - order.createdAt.getTime()) / 1000));
    if (["CANCELLED", "REJECTED"].includes(order.status)) { add("cancelaciones", order.attention?.waiter.name || "Sin mozo", 1, cents(order.total.toFixed(2))); continue; }
    if (order.status === "AWAITING_WAITER") continue;
    const day = order.createdAt.toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    const hour = new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", hour12: false }).format(order.createdAt);
    add("día", day, 1, cents(order.total.toFixed(2))); add("hora", hour, 1, cents(order.total.toFixed(2))); add("mozo", order.attention?.waiter.name || "Sin mozo", 1, cents(order.total.toFixed(2)));
    for (const item of order.items) {
      if (["CANCELLED", "REJECTED"].includes(item.status)) continue;
      const cost = cents(item.cost.mul(item.quantity).toFixed(2)), revenue = cents(item.price.toFixed(2)) * item.quantity;
      add("producto", item.name, item.quantity, revenue, cost); add("categoría", item.product.category.name, item.quantity, revenue, cost); add("estación", item.station, item.quantity, revenue, cost);
      if (item.preparedAt && item.readyAt) preparation.push(Math.max(0, (item.readyAt.getTime() - item.preparedAt.getTime()) / 1000));
      if (item.readyAt && item.deliveredAt) service.push(Math.max(0, (item.deliveredAt.getTime() - item.readyAt.getTime()) / 1000));
    }
  }
  for (const payment of payments) add("medio de pago", payment.method, 1, cents(payment.amount.toFixed(2)));
  for (const refund of refunds) { add("reembolsos", refund.payment.method, 1, cents(refund.amount.toFixed(2))); add("medio de pago", refund.payment.method, 0, -cents(refund.amount.toFixed(2))); }
  for (const account of accounts) if (account.paidAt && account.requestedAt) collection.push(Math.max(0, (account.paidAt.getTime() - account.requestedAt.getTime()) / 1000));
  const mean = (values: number[]) => values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  const zero = new Prisma.Decimal(0);
  const byIngredient = new Map<string, { consumed: Prisma.Decimal; waste: Prisma.Decimal; variance: Prisma.Decimal; counted: boolean }>();
  for (const move of movements) {
    const bucket = byIngredient.get(move.ingredientId) ?? { consumed: zero, waste: zero, variance: zero, counted: false };
    if (move.kind === "CONSUMO") bucket.consumed = bucket.consumed.add(move.quantity.abs());
    else if (move.kind === "MERMA") bucket.waste = bucket.waste.add(move.quantity.abs());
    else if (move.kind === "CONTEO") { bucket.counted = true; bucket.variance = bucket.variance.add(move.quantity); }
    byIngredient.set(move.ingredientId, bucket);
  }
  return { from: data.from, to: data.to, collected: decimal(payments.reduce((sum, p) => sum + cents(p.amount.toFixed(2)), 0) - refunds.reduce((sum, r) => sum + cents(r.amount.toFixed(2)), 0)), orderCount: orders.length,
    timingsSeconds: { validation: mean(validation), preparation: mean(preparation), service: mean(service), collection: mean(collection) },
    rows: [...aggregates.values()].map(row => ({ ...row, revenue: decimal(row.revenue), cost: decimal(row.cost), margin: decimal(row.revenue - row.cost), foodCostPercent: row.revenue ? Math.round(row.cost * 10000 / row.revenue) / 100 : null })),
    replenishment: ingredients.map(i => {
      const stats = byIngredient.get(i.id);
      return { id: i.id, name: i.name, unit: i.unit, stock: i.stock.toFixed(3), minimum: i.minimum.toFixed(3), suggested: i.minimum.sub(i.stock).gt(0) ? i.minimum.sub(i.stock).toFixed(3) : "0.000", consumed: (stats?.consumed ?? zero).toFixed(3), counted: Boolean(stats?.counted), variance: (stats?.variance ?? zero).toFixed(3), waste: (stats?.waste ?? zero).toFixed(3) };
    }),
    shifts, purchases, alerts, inventory: movements.map(m => ({ ingredientId: m.ingredientId, kind: m.kind, quantity: m.quantity.toFixed(3), reason: m.reason, createdAt: m.createdAt })) };
}

export function reportCsv(rows: { dimension: string; name: string; count: number; revenue: string; cost: string; margin: string }[]) {
  const cell = (v: string | number) => `"${String(v).replace(/^[\t\r\n ]*[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  return "\uFEFF" + [["Dimensión", "Nombre", "Cantidad", "Venta", "Costo", "Margen"], ...rows.map(r => [r.dimension, r.name, r.count, r.revenue, r.cost, r.margin])].map(row => row.map(cell).join(";")).join("\r\n");
}
