"use client";
import { useState } from "react";
import Link from "next/link";
import { UtensilsCrossed, Armchair, CookingPot, Printer, Wallet, Sparkles, Check, Clock } from "lucide-react";
import { Button } from "@restaurant/ui";
import { cents, money, statusLabels } from "@restaurant/contracts";
import { mutation, User, Order, Table, dateTime, type Run } from "@/lib/client";
import { DisclosureSummary } from "@/components/disclosure-summary";
import { ActionMenu } from "@/components/action-menu";
import { ReasonDialog } from "@/components/reason-dialog";
import { KitchenBoard } from "@/modules/pedidos/kitchen-board";
import { PendingEdit } from "@/modules/pedidos/pending-edit";
import { accountKey, accountTotals, BILLABLE } from "@/modules/cuentas/account-due";
import { Pagination, usePaged } from "@/components/pagination";
import { Select } from "@/components/select";
import { UndoButton } from "@/modules/pedidos/undo-button";

const accountDueCents = (group: Order[]) => accountTotals(group).due;

const limaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function isTodayLima(iso: string) {
  return limaDateFormatter.format(new Date(iso)) === limaDateFormatter.format(new Date());
}

export function OrdersView({ orders, tables = [], user, run, busy, onCollect }: { orders: Order[]; tables?: Table[]; user: User; run: Run; busy: boolean; onCollect?: (accountKey: string) => void }) {
  const [filter, setFilter] = useState(user.role === "CASHIER" ? "unpaid" : "active");
  const kitchenView = user.role === "KITCHEN";
  // Acción que necesita motivo (rechazar, cancelar, anular): se pide en una ventana en lugar de prompt().
  const [asking, setAsking] = useState<{ title: string; confirm: string; success: string; send: (reason: string) => Promise<unknown> } | null>(null);

  const done: Record<string, string> = { confirm: "Pedido confirmado y enviado a cocina.", prepare: "Pedido en preparación.", ready: "Pedido listo para recoger.", acknowledge: "Avisado: vas a recoger el pedido.", deliver: "Entrega confirmada.", reject: "Pedido rechazado.", cancel: "Pedido cancelado." };
  async function action(order: Order, value: string) {
    const send = (reason = "") => mutation(`orders/${order.id}/transition`, { action: value, version: order.version, reason });
    if (value === "reject") return setAsking({ title: `Rechazar el pedido #${order.accountNumber}`, confirm: "Rechazar pedido", success: done.reject, send });
    if (value === "cancel") return setAsking({ title: `Cancelar el pedido #${order.accountNumber}`, confirm: "Cancelar pedido", success: done.cancel, send });
    await run(() => send(), done[value]);
  }
  const voidItem = (item: Order["items"][number]) => setAsking({
    title: `Anular «${item.name}»`, confirm: "Anular plato", success: `«${item.name}» anulado.`,
    send: reason => mutation(`items/${item.id}/transition`, { action: "cancel", version: item.version, reason })
  });
  const reasonDialog = (
    <ReasonDialog open={Boolean(asking)} title={asking?.title ?? ""} confirmLabel={asking?.confirm ?? ""} busy={busy} onClose={() => setAsking(null)}
      onSubmit={reason => { const current = asking; if (current) void run(() => current.send(reason), current.success); }} />
  );

  function actions(order: Order) {
    const waiter = ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role);
    const kitchen = ["ADMIN", "KITCHEN"].includes(user.role);

    return (
      <>
        {order.status === "AWAITING_WAITER" && waiter && (
          <>
            <Button disabled={busy} className="button-primary" onClick={() => void action(order, "confirm")}>
              Confirmar y enviar a cocina
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => void action(order, "reject")}>
              Rechazar
            </Button>
          </>
        )}
        {order.status === "PENDING" && kitchen && (
          <Button disabled={busy} className="button-primary" onClick={() => void action(order, "prepare")}>
            Iniciar preparación
          </Button>
        )}
        {order.status === "PREPARING" && kitchen && (
          <Button disabled={busy} className="button-primary" onClick={() => void action(order, "ready")}>
            Marcar listo
          </Button>
        )}
        {order.status === "READY" && waiter && (
          <>
            {!order.acknowledgedAt && (
              <Button disabled={busy} className="button-primary" onClick={() => void action(order, "acknowledge")}>
                Voy a recoger
              </Button>
            )}
            <Button disabled={busy} variant="outline" onClick={() => void action(order, "deliver")}>
              Confirmar entrega
            </Button>
          </>
        )}
        {["ADMIN", "SUPERVISOR"].includes(user.role) && ["AWAITING_WAITER", "PENDING", "PREPARING", "READY"].includes(order.status) && (
          <ActionMenu label={`Más acciones del pedido #${order.accountNumber}${order.round > 1 ? ` · comanda ${order.round}` : ""}`} actions={[
            { label: "Cancelar pedido", danger: true, disabled: busy, onSelect: () => void action(order, "cancel") }
          ]} />
        )}
      </>
    );
  }

  const allGroups = [...new Set(orders.map(o => o.accountId))].map(id => orders.filter(o => o.accountId === id));
  const unpaidAccountIds = new Set(allGroups.filter(g => accountDueCents(g) > 0).map(g => g[0].accountId));
  const visible = orders.filter(
    o => filter === "all" ||
      (filter === "unpaid" && unpaidAccountIds.has(o.accountId)) ||
      filter === o.status ||
      (filter === "active" && !["DELIVERED", "CANCELLED", "REJECTED"].includes(o.status))
  );
  // Fuera de cocina se muestra un pedido por mesa con todas sus comandas, aunque el filtro coincida solo con una.
  const accounts = [...new Set(visible.map(o => o.accountId))].map(id =>
    orders.filter(o => o.accountId === id).sort((a, b) => a.number - b.number)
  );
  // 12 pedidos por página; se llama siempre (antes del retorno de cocina) por las reglas de los hooks.
  const pagedAccounts = usePaged(accounts, 12);

  const plates = (list: Order[]) => list.reduce((sum, o) => sum + o.items.filter(i => !["CANCELLED", "REJECTED"].includes(i.status)).reduce((n, i) => n + i.quantity, 0), 0);
  // Se despliega solo lo que pide una acción del que mira (por confirmar, listo para recoger).
  const needsLook = (list: Order[]) => list.some(o => o.status === "AWAITING_WAITER" || o.items.some(i => i.status === "READY"));

  /**
   * Platos de una comanda. La acción de la comanda completa (Iniciar preparación, Confirmar entrega…) es la principal;
   * la de cada plato queda a la vista solo si ese plato va en otra etapa que la comanda (p. ej. la bebida lista antes
   * que la comida). Si no, va en su menú «⋮»: antes cada tarjeta repetía cuatro botones para lo mismo.
   * En cocina las columnas ya separan los platos por etapa, así que sus acciones por plato siempre van en el menú.
   */
  function itemList(order: Order, kitchenCard = false) {
    const kitchenRole = ["ADMIN", "KITCHEN"].includes(user.role);
    const floorRole = ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role);
    const step = (item: Order["items"][number], value: string, message: string) => () =>
      void run(() => mutation(`items/${item.id}/transition`, { action: value, version: item.version }), message);
    return (
      <>
        {order.items.map(item => {
          const own = [
            kitchenRole && item.status === "PENDING" && { label: "Preparar plato", disabled: busy, onSelect: step(item, "prepare", `${item.name}: en preparación.`) },
            kitchenRole && item.status === "PREPARING" && { label: "Plato listo", disabled: busy, onSelect: step(item, "ready", `${item.name}: listo para recoger.`) },
            floorRole && item.status === "READY" && !item.acknowledgedAt && { label: "Voy a recoger el plato", disabled: busy, onSelect: step(item, "acknowledge", `Vas a recoger ${item.name}.`) },
            floorRole && item.status === "READY" && { label: "Entregar plato", disabled: busy, onSelect: step(item, "deliver", `${item.name} entregado.`) }
          ].filter(a => a !== false);
          const apart = !kitchenCard && item.status !== order.status;
          const canVoid = (["ADMIN", "SUPERVISOR"].includes(user.role) && ["PENDING", "PREPARING", "READY"].includes(item.status)) || (user.role === "WAITER" && item.status === "PENDING");
          const menu = [...(apart ? [] : own), canVoid && { label: "Anular plato", danger: true, disabled: busy, onSelect: () => voidItem(item) }].filter(a => a !== false);
          return (
            <div className="order-item" key={item.id}>
              <div className="order-item-line">
                <strong>{item.name}</strong>
                {/* El «⋮» del plato va en su misma línea: en una fila aparte ocupaba una franja vacía por plato. */}
                <span className="order-item-qty">× {item.quantity}{menu.length > 0 && <ActionMenu label={`Más acciones de ${item.name}`} actions={menu} />}</span>
              </div>
              <span className="station-label">{item.station === "BAR" ? "Barra" : item.station === "KITCHEN" ? "Cocina" : item.station}</span>
              <span className="badge">{statusLabels[item.status]}</span>
              {item.notes && <p className="item-instruction">{item.notes}</p>}
              {!!item.modifiers?.length && <p className="item-instruction">{item.modifiers.map(o => o.name).join(" · ")}</p>}
              <div className="order-actions">
                {kitchenRole && <UndoButton item={item} run={run} busy={busy} />}
                {apart && own.map((a, i) => (
                  <Button key={a.label} variant={i === own.length - 1 ? "default" : "outline"} disabled={busy} onClick={a.onSelect}>{a.label}</Button>
                ))}
              </div>
            </div>
          );
        })}
        {order.notes && <p className="order-notes">Observaciones: {order.notes}</p>}
      </>
    );
  }

  /** `due` es `null` mientras ninguna comanda esté confirmada: aún no hay cuenta que saldar. */
  function summaryLine(list: Order[], total: number, due: number | null) {
    const count = plates(list);
    return (
      <p className="order-summary">
        <span>{count} {count === 1 ? "plato" : "platos"}</span>
        <span>Total <strong>{money(total)}</strong></span>
        {due !== null && <span>Saldo <strong>{money(due)}</strong></span>}
      </p>
    );
  }

  const batch = (order: Order, from: string, path: "preparar" | "listo", message: string) => run(() => mutation(`kds/items/lote/${path}`, {
    items: order.items.filter(i => i.status === from).map(i => ({ id: i.id, version: i.version }))
  }), message);

  /** Cocina: la comanda completa a la vista, porque es lo que se prepara. */
  function renderCommand(order: Order) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 60000));
    const activeStage = ["PENDING", "PREPARING"].includes(order.status);
    const delayed = activeStage && mins >= 15;
    return (
      <article key={order.id} className={`order-card ${order.status === "READY" ? "order-ready" : ""} ${delayed ? "order-delayed" : ""}`}>
        <div className="order-card-header">
          <div>
            <h3>Pedido #{order.accountNumber}{order.round > 1 ? ` · comanda ${order.round}` : ""}</h3>
            <span className="order-table-label"><Armchair size={15} aria-hidden /> Mesa {order.tableName}</span>
          </div>
          {activeStage && (
            <span className={`order-age ${delayed ? "is-delayed" : ""}`} title="Tiempo desde el ingreso de la comanda">
              {mins < 1 ? "Recién" : `${mins} min`}
            </span>
          )}
        </div>
        <small className="order-timestamp"><Clock size={13} aria-hidden /> {dateTime(order.createdAt)}</small>
        {itemList(order, true)}
        <div className="order-actions">
          {/* Los platos visibles de la tarjeta (su estación y etapa) en una sola operación: todo o nada, un solo aviso. */}
          {order.items.some(i => i.status === "PENDING") && <Button disabled={busy} onClick={() => void batch(order, "PENDING", "preparar", `Pedido #${order.accountNumber}: en preparación.`)}>Iniciar preparación</Button>}
          {order.items.some(i => i.status === "PREPARING") && <Button disabled={busy} onClick={() => void batch(order, "PREPARING", "listo", `Pedido #${order.accountNumber}: listo para recoger.`)}>Marcar platos listos</Button>}
          <Button asChild variant="outline">
            <Link href={`/panel/ticket/${order.id}?tipo=comanda`}>
              <Printer size={16} aria-hidden /> Imprimir comanda
            </Link>
          </Button>
        </div>
      </article>
    );
  }

  /**
   * Panel de mozo, caja y administración: una tarjeta compacta por pedido de la mesa.
   * Siempre a la vista: mesa, estado, total, saldo y acciones. Los platos se despliegan al pulsar.
   */
  function renderAccount(group: Order[]) {
    const [first] = group;
    const multi = group.length > 1;
    const account = accountTotals(group);
    // Un pedido aún sin confirmar no suma a la cuenta, pero el mozo necesita ver su importe.
    const total = (account.billable.length ? account.total : group.reduce((sum, o) => sum + cents(o.total), 0)) / 100;
    const dueCents = account.due;
    const due = dueCents / 100;
    return (
      <article key={first.accountId} className={`order-card ${group.some(o => o.status === "READY") ? "order-ready" : ""}`}>
        <div className="order-card-header">
          <div>
            <h3>Pedido #{first.accountNumber}</h3>
            <span className="order-table-label"><Armchair size={15} aria-hidden /> Mesa {first.tableName}</span>
          </div>
          {multi
            ? <span className="badge">{group.length} comandas</span>
            : <span className={`badge status-${first.status.toLowerCase()}`}>{statusLabels[first.status]}</span>}
        </div>
        <small className="order-timestamp">
          <Clock size={13} aria-hidden /> {dateTime(first.createdAt)} {first.guestName && `· ${first.guestName}`}
        </small>
        {summaryLine(group, total, account.billable.length ? due : null)}

        {multi && (
          <ul className="order-rounds">
            {group.map(order => (
              <li key={order.id}>
                <div className="order-round-head">
                  <span>Comanda {order.round}</span>
                  <span className={`badge status-${order.status.toLowerCase()}`}>{statusLabels[order.status]}</span>
                </div>
                <div className="order-actions">
                  {actions(order)}
                  {user.role === "CUSTOMER" && (
                    <Button asChild variant="outline"><Link href={`/pedido/${order.id}`}>Ver seguimiento</Link></Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <details className="order-detail" open={needsLook(group)}>
          <DisclosureSummary>Ver platos</DisclosureSummary>
          <div>
            {group.map(order => (
              <section key={order.id} className="order-round-items" aria-label={multi ? `Comanda ${order.round}` : undefined}>
                {multi && <h4>Comanda {order.round}</h4>}
                {itemList(order)}
                {order.status === "AWAITING_WAITER" && ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role) && <PendingEdit key={order.version} order={order} run={run} busy={busy} />}
              </section>
            ))}
          </div>
        </details>

        <div className="order-actions order-card-footer">
          {!multi && actions(first)}
          {/* La precuenta solo existe con platos confirmados; antes se imprimía una hoja en S/ 0.00. */}
          {user.role !== "CUSTOMER" ? account.billable.length > 0 && (
            <Button asChild variant="outline">
              <Link href={`/panel/ticket/${first.id}?tipo=precuenta`}>
                <Printer size={16} aria-hidden /> Imprimir precuenta
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline"><Link href={`/pedido/${first.id}`}>Ver seguimiento</Link></Button>
          )}
        </div>
        {/* Se cobra en un solo lugar: Caja (turno, detalle con IGV, división, vuelto y comprobante). */}
        {onCollect && ["ADMIN", "CASHIER"].includes(user.role) && dueCents > 0 && (
          <div className="order-actions">
            <Button className="button-primary" onClick={() => onCollect(accountKey(first))}>Cobrar en caja · {money(due)}</Button>
          </div>
        )}
      </article>
    );
  }

  if (kitchenView) return <><KitchenBoard orders={orders} renderOrder={renderCommand} />{reasonDialog}</>;

  // Métricas de control operativo por rol (hoy en zona horaria America/Lima)
  const todayOrders = orders.filter(o => isTodayLima(o.createdAt));
  const unpaidGroups = allGroups.filter(g => accountDueCents(g) > 0);
  const awaitingCount = orders.filter(o => o.status === "AWAITING_WAITER").length;
  const inKitchenCount = orders.filter(o => ["PENDING", "PREPARING"].includes(o.status)).length;
  const readyCount = orders.filter(o => o.status === "READY").length;
  const deliveredToday = todayOrders.filter(o => o.status === "DELIVERED");
  const deliveredCount = deliveredToday.length;
  const deliveredPlates = deliveredToday.reduce((sum, o) => sum + plates([o]), 0);

  // Métricas de caja
  const unpaidOrders = unpaidGroups;
  const unpaidAmount = unpaidGroups.reduce((sum, g) => sum + accountDueCents(g), 0) / 100;
  const todayGroups = [...new Set(todayOrders.map(o => o.accountId))].map(id => orders.filter(o => o.accountId === id));
  const paidOrders = todayGroups.filter(g => g.some(o => BILLABLE.includes(o.status)) && g.some(o => cents(o.paid) > 0) && accountDueCents(g) === 0);
  const totalCollected = todayOrders.reduce((sum, o) => sum + cents(o.paid), 0) / 100;

  // Métricas de mesas
  const activeTablesCount = tables.filter(t => t.attentions.length > 0).length;
  const waiterTablesCount = tables.filter(t => t.attentions[0]?.waiterId === user.id).length;

  return (
    <>
      {user.role === "WAITER" && (
        <div className="panel-kpi-bar waiter-kpis" aria-label="Resumen de atención de mozo">
          <div className={`kpi-chip ${awaitingCount > 0 ? "kpi-alert" : ""}`} title="Pedidos por QR esperando tu confirmación">
            <Clock size={16} aria-hidden />
            <span><strong>{awaitingCount}</strong> por confirmar</span>
          </div>
          <div className="kpi-chip" title="En preparación en cocina y barra">
            <CookingPot size={16} aria-hidden />
            <span><strong>{inKitchenCount}</strong> en cocina</span>
          </div>
          <div className={`kpi-chip ${readyCount > 0 ? "kpi-success" : ""}`} title="Listos para llevar a la mesa">
            <Sparkles size={16} aria-hidden />
            <span><strong>{readyCount}</strong> listos para servir</span>
          </div>
          <div className="kpi-chip" title="Pedidos atendidos y entregados hoy">
            <UtensilsCrossed size={16} aria-hidden />
            <span><strong>{deliveredCount}</strong> atendidos hoy <small className="small-muted">({deliveredPlates} platos)</small></span>
          </div>
          <div className="kpi-chip" title="Tus mesas con atención abierta">
            <Armchair size={16} aria-hidden />
            <span><strong>{waiterTablesCount}</strong> mesas activas</span>
          </div>
        </div>
      )}

      {user.role === "CASHIER" && (
        <div className="panel-kpi-bar cashier-kpis" aria-label="Resumen de caja">
          <div className={`kpi-chip ${unpaidOrders.length > 0 ? "kpi-alert" : ""}`} title="Cuentas con saldo pendiente de pago">
            <Clock size={16} aria-hidden />
            <span><strong>{unpaidOrders.length}</strong> por cobrar (<strong>{money(unpaidAmount)}</strong>)</span>
          </div>
          <div className="kpi-chip kpi-success" title="Pedidos totalmente cobrados y saldados">
            <Check size={16} aria-hidden />
            <span><strong>{paidOrders.length}</strong> cobrados</span>
          </div>
          <div className="kpi-chip" title="Dinero total cobrado y conciliado hoy">
            <Wallet size={16} aria-hidden />
            <span>Recaudado hoy: <strong>{money(totalCollected)}</strong></span>
          </div>
          <div className="kpi-chip" title="Mesas actualmente abiertas">
            <Armchair size={16} aria-hidden />
            <span><strong>{activeTablesCount}</strong> mesas abiertas</span>
          </div>
        </div>
      )}

      {user.role === "ADMIN" && (
        <div className="panel-kpi-bar admin-kpis" aria-label="Resumen gerencial de la posada">
          <div className="kpi-chip" title="Mesas ocupadas respecto al total">
            <Armchair size={16} aria-hidden />
            <span><strong>{activeTablesCount}/{tables.length}</strong> mesas ocupadas</span>
          </div>
          <div className={`kpi-chip ${awaitingCount > 0 ? "kpi-alert" : ""}`} title="Pedidos de clientes pendientes de confirmación">
            <Clock size={16} aria-hidden />
            <span><strong>{awaitingCount}</strong> por confirmar</span>
          </div>
          <div className="kpi-chip" title="En preparación en cocina y barra">
            <CookingPot size={16} aria-hidden />
            <span><strong>{inKitchenCount}</strong> en cocina</span>
          </div>
          <div className={`kpi-chip ${readyCount > 0 ? "kpi-success" : ""}`} title="Listos para servir">
            <Sparkles size={16} aria-hidden />
            <span><strong>{readyCount}</strong> listos</span>
          </div>
          <div className="kpi-chip" title="Pedidos atendidos y entregados hoy">
            <UtensilsCrossed size={16} aria-hidden />
            <span><strong>{deliveredCount}</strong> atendidos hoy</span>
          </div>
          <div className={`kpi-chip ${unpaidOrders.length > 0 ? "kpi-alert" : ""}`} title="Saldo total pendiente de cobro">
            <Wallet size={16} aria-hidden />
            <span>Por cobrar: <strong>{money(unpaidAmount)}</strong></span>
          </div>
          <div className="kpi-chip kpi-success" title="Total recaudado hoy">
            <Check size={16} aria-hidden />
            <span>Cobrado hoy: <strong>{money(totalCollected)}</strong></span>
          </div>
        </div>
      )}

      <div className="table-head">
        <p className="small-note table-summary">{accounts.length === 1 ? "1 pedido" : `${accounts.length} pedidos`} en esta vista</p>
        <div className="table-filters">
          <Select aria-label="Mostrar" value={filter} onChange={e => setFilter(e.target.value)} options={[
            { value: "active", label: "Pendientes de entrega" },
            { value: "unpaid", label: "Pendientes de cobro" },
            { value: "all", label: "Todos los pedidos" },
            ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))
          ]} />
        </div>
      </div>

      {accounts.length ? (
        <>
          <div className="orders-grid">{pagedAccounts.pageItems.map(renderAccount)}</div>
          <Pagination {...pagedAccounts} onPage={pagedAccounts.setPage} label="pedidos" />
        </>
      ) : (
        <p className="workspace-message">No hay pedidos en esta vista.</p>
      )}
      {reasonDialog}
    </>
  );
}
