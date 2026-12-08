import { cents } from "@restaurant/contracts";
import type { Order } from "@/lib/client";

/** Comandas que suman a la cuenta: confirmadas y no anuladas (igual que `BILLABLE` del servidor). */
export const BILLABLE: readonly string[] = ["PENDING", "PREPARING", "READY", "DELIVERED"];

/**
 * Totales de la cuenta de una mesa en céntimos, a partir de sus comandas.
 * Es la misma cuenta que `accountBalance` del servidor (`cuentas/balance.ts`): descuento con tope en el consumo,
 * propina y recargo solo si hay algo que cobrar, y pagos netos de todas las comandas.
 * Pedidos, Mesas y Caja la usan para mostrar el mismo saldo; el cobro siempre lo vuelve a calcular el servidor.
 */
export function accountTotals(group: Order[]) {
  const first = group[0];
  const billable = group.filter(o => BILLABLE.includes(o.status));
  const consumption = billable.reduce((sum, o) => sum + cents(o.total), 0);
  const discount = Math.min(consumption, cents(first?.accountDiscount ?? "0"));
  // accountTip ya trae propina + recargo de servicio.
  const charges = billable.length ? cents(first?.accountTip ?? "0") : 0;
  const total = consumption - discount + charges;
  const paid = group.reduce((sum, o) => sum + cents(o.paid), 0);
  return { billable, consumption, discount, charges, total, paid, due: Math.max(0, total - paid) };
}

/** Estado de la cuenta de la mesa con el mismo nombre en Mesas y en Caja. */
export const accountStatusLabels: Record<string, string> = { OPEN: "Abierta", BILL_REQUESTED: "Pidió la cuenta", PAID: "Pagada", CLOSED: "Cerrada" };

/** Clave de la cuenta: la atención de la mesa (o el pedido raíz si no tiene atención). La usa Caja para seleccionarla. */
export const accountKey = (order: Order) => order.attentionId || order.accountId;
