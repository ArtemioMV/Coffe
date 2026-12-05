import { z } from "zod";
import { assert } from "@/lib/http";
import { serial } from "@/lib/transaction";
import { type Actor } from "@/lib/actor";
import { event, staffIds } from "@/modules/notificaciones/service";
import { refreshAccountCharges } from "@/modules/cuentas/charges";

export async function moveAttention(id: string, input: unknown, actor: Actor) {
  assert(["ADMIN", "SUPERVISOR", "WAITER"].includes(actor.role), 403, "No tienes permiso para trasladar cuentas");
  const data = z.object({ targetTableId: z.cuid(), version: z.number().int().min(0), merge: z.boolean().default(false), reason: z.string().trim().min(5).max(300) }).parse(input);
  return serial(async tx => {
    const source = await tx.attention.findUnique({ where: { id } });
    assert(source && (actor.role !== "WAITER" || source.waiterId === actor.id), 404, "Atención no encontrada");
    assert(!source.closedAt && source.status === "OPEN" && source.version === data.version, 409, "La atención cambió o su cuenta no está abierta");
    assert(source.tableId !== data.targetTableId, 422, "Elige otra mesa");
    const table = await tx.diningTable.findUnique({ where: { id: data.targetTableId } });
    assert(table?.active, 404, "Mesa de destino no disponible");
    const target = await tx.attention.findFirst({ where: { tableId: table.id, closedAt: null } });
    if (data.merge) {
      assert(target && target.status === "OPEN", 409, "La mesa de destino debe tener una cuenta abierta");
      assert(actor.role !== "WAITER" || target.waiterId === actor.id, 404, "Atención de destino no encontrada");
      await tx.order.updateMany({ where: { attentionId: source.id }, data: { attentionId: target.id, version: { increment: 1 } } });
      const orders = await tx.order.findMany({ where: { attentionId: target.id }, orderBy: { number: "asc" } });
      for (const [index, order] of orders.entries()) {
        await tx.order.update({ where: { id: order.id }, data: { parentId: index === 0 ? null : orders[0].id, round: index + 1 } });
        await tx.orderHistory.create({ data: { orderId: order.id, actorId: actor.id, status: "TRANSFERRED", reason: `Cuenta unida a mesa ${table.name}: ${data.reason}` } });
      }
      await tx.attention.update({ where: { id: source.id }, data: { status: "CLOSED", closedAt: new Date(), discount: 0, tip: 0, serviceCharge: 0, version: { increment: 1 } } });
      await tx.attention.update({ where: { id: target.id }, data: { discount: target.discount.add(source.discount), tip: target.tip.add(source.tip), serviceCharge: target.serviceCharge.add(source.serviceCharge), discountReason: [target.discountReason, source.discountReason].filter(Boolean).join("; ").slice(0, 300), version: { increment: 1 } } });
      await refreshAccountCharges(tx, target.id);
    } else {
      assert(!target, 409, "La mesa de destino ya tiene una atención abierta");
      await tx.attention.update({ where: { id }, data: { tableId: table.id, version: { increment: 1 } } });
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: `attention.${data.merge ? "merge" : "move"}`, resource: JSON.stringify({ source: source.id, target: target?.id, fromTable: source.tableId, toTable: table.id, reason: data.reason }) } });
    await event(tx, "attention.transferred", source.id, `Cuenta ${data.merge ? "unida" : "trasladada"} a mesa ${table.name}`,
      [...new Set([source.waiterId, ...(target ? [target.waiterId] : []), ...await staffIds(tx, ["ADMIN", "CASHIER"])])].filter(userId => userId !== actor.id), data.reason);
    return { attentionId: data.merge ? target!.id : source.id, tableId: table.id };
  });
}
