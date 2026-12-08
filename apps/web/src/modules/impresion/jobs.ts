import { cents, decimal } from "@restaurant/contracts";
import type { Prisma } from "@restaurant/database";
import { orderInclude, orderLabel } from "@/modules/pedidos/order-model";
import { limaDateTime, renderDocument, type PaperWidth, type PrintItem } from "./render";

/**
 * Cola de impresión sin dependencias de caja ni de pedidos (la usan ambos): así no se forman ciclos de importación.
 */
export type JobDraft = { printerId: string; kind: string; orderId?: string | null; title: string; text: string; actorId?: string | null };
export type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export const isLive = (status: string) => !["CANCELLED", "REJECTED"].includes(status);

export async function enqueue(tx: Prisma.TransactionClient, jobs: JobDraft[]) {
  if (!jobs.length) return 0;
  await tx.printJob.createMany({ data: jobs });
  return jobs.length;
}

export function printItems(items: FullOrder["items"], withAmount: boolean): PrintItem[] {
  return items.filter(i => isLive(i.status)).map(i => {
    const modifiers = Array.isArray(i.modifiers) ? (i.modifiers as { name: string }[]).map(m => m.name) : [];
    return { quantity: i.quantity, name: i.name, notes: i.notes ?? "", modifiers, amount: withAmount ? decimal(cents(i.price.toFixed(2)) * i.quantity) : undefined };
  });
}

/** Comanda de una impresora: solo los platos de sus estaciones (o todos, si se eligió esa impresora a mano). */
export function comandaJob(order: FullOrder, printer: { id: string; width: number; stations: string[] }, stationNames: Map<string, string>, options: { allItems?: boolean; actorId?: string | null } = {}): JobDraft | null {
  const items = options.allItems ? order.items : order.items.filter(i => printer.stations.includes(i.station));
  if (!items.some(i => isLive(i.status))) return null;
  const table = order.attention?.table.name ?? "—";
  return {
    printerId: printer.id, kind: "comanda", orderId: order.id, actorId: options.actorId ?? null,
    title: `Comanda ${orderLabel(order)} · Mesa ${table}`,
    text: renderDocument({
      kind: "comanda", width: printer.width as PaperWidth, business: { name: "" }, heading: `Pedido ${orderLabel(order)}`, table,
      when: limaDateTime(order.createdAt), guestName: order.guestName, notes: order.notes, items: printItems(items, false),
      station: [...new Set(items.filter(i => isLive(i.status)).map(i => stationNames.get(i.station) ?? i.station))].join(" y ")
    })
  };
}

export async function stationNames(tx: Prisma.TransactionClient) {
  return new Map((await tx.kitchenStation.findMany({ select: { code: true, name: true } })).map(s => [s.code, s.name]));
}

/**
 * Comandas automáticas: al confirmarse un pedido, cada impresora activa con impresión automática recibe los platos de
 * sus estaciones. Corre en la misma transacción que la confirmación (si la confirmación falla, no se imprime nada).
 */
export async function queueKitchenTickets(tx: Prisma.TransactionClient, orderId: string) {
  const printers = await tx.printer.findMany({ where: { active: true, autoPrint: true, NOT: { stations: { isEmpty: true } } } });
  if (!printers.length) return 0;
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
  const names = await stationNames(tx);
  return enqueue(tx, printers.map(printer => comandaJob(order, printer, names)).filter((job): job is JobDraft => job !== null));
}
