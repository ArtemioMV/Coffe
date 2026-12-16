"use client";
import { useState } from "react";
import Link from "next/link";
import { Armchair, ClipboardList, Printer, Users } from "lucide-react";
import { Button } from "@restaurant/ui";
import { mutation, type Order, type Run, type Table, type User } from "@/lib/client";
import { money, statusLabels } from "@restaurant/contracts";
import { PanelButton } from "@/components/side-panel";
import { Select } from "@/components/select";
import { Pagination, usePaged } from "@/components/pagination";
import { accountKey, accountStatusLabels, accountTotals } from "@/modules/cuentas/account-due";
import { TableForm, TableMenu, canCloseTable, closeLabel, closeTable, tableRights } from "./table-menu";

type Props = { tables: Table[]; orders: Order[]; user: User; run: Run; busy: boolean; initialTableId?: string | null; onSelect?: (id: string) => void; onCollect?: (accountKey: string) => void };

type State = "libre" | "atencion" | "inactiva";
const stateLabel: Record<State, string> = { libre: "Libre", atencion: "En atención", inactiva: "Desactivada" };
const stateOf = (table: Table): State => (!table.active ? "inactiva" : table.attentions[0] ? "atencion" : "libre");

/** Entregas y saldo al día: requisito para cerrar la atención (el servidor lo vuelve a comprobar). */
function resolvedFor(orders: Order[]) {
  return orders.every(o => ["CANCELLED", "REJECTED", "DELIVERED"].includes(o.status))
    && accountTotals(orders).due === 0;
}

export function TablesView({ tables, orders, user, run, busy, initialTableId = null, onSelect, onCollect }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(initialTableId);
  const [stateFilter, setStateFilter] = useState<"all" | State>("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  // Salón: tablero de mesas con el detalle al lado (operación). Lista: tabla para revisar y administrar.
  const [view, setView] = useState<"salon" | "lista">("salon");

  const allZones = [...new Set(tables.map(table => table.zone))];
  const filteredTables = tables.filter(
    table => (stateFilter === "all" || stateOf(table) === stateFilter) && (zoneFilter === "all" || table.zone === zoneFilter)
  );
  const visibleZones = [...new Set(filteredTables.map(table => table.zone))];
  const ordersOf = (table: Table) => { const attention = table.attentions[0]; return attention ? orders.filter(order => order.attentionId === attention.id) : []; };

  const selected = filteredTables.find(table => table.id === selectedId) ?? filteredTables[0] ?? tables.find(table => table.id === selectedId) ?? tables[0];
  const selectedOrders = selected ? ordersOf(selected) : [];

  const counts = {
    all: tables.length,
    libre: tables.filter(t => stateOf(t) === "libre").length,
    atencion: tables.filter(t => stateOf(t) === "atencion").length,
    inactiva: tables.filter(t => stateOf(t) === "inactiva").length
  };
  const filters: ["all" | State, string][] = [["all", `Todas (${counts.all})`], ["libre", `Libres (${counts.libre})`], ["atencion", `En atención (${counts.atencion})`], ...(counts.inactiva ? [["inactiva", `Desactivadas (${counts.inactiva})`] as ["inactiva", string]] : [])];

  return (
    <>
      {!selected ? (
        <>
          {user.role === "ADMIN" && <div className="section-actions"><NewTableForm run={run} busy={busy} /></div>}
          <p className="empty-state">Todavía no hay mesas registradas.{user.role === "ADMIN" ? " Agrega la primera con «Agregar una mesa»." : ""}</p>
        </>
      ) : (
        <>
          {/* Una sola barra: título a la izquierda; zona, vista y «Agregar una mesa» juntos a la derecha. */}
          <div className="table-head">
            <h2>Estado de mesas</h2>
            <div className="table-filters">
              {allZones.length > 1 && (
                <Select aria-label="Filtrar por zona" value={zoneFilter} onChange={e => setZoneFilter(e.target.value)}
                  options={[{ value: "all", label: "Todas las zonas" }, ...allZones.map(z => ({ value: z, label: z }))]} />
              )}
              <div className="mesas-view-switch" role="group" aria-label="Forma de ver las mesas">
                <button type="button" className={`mesa-filter-btn ${view === "salon" ? "active" : ""}`} aria-pressed={view === "salon"} onClick={() => setView("salon")}>Salón</button>
                <button type="button" className={`mesa-filter-btn ${view === "lista" ? "active" : ""}`} aria-pressed={view === "lista"} onClick={() => setView("lista")}>Lista</button>
              </div>
              {user.role === "ADMIN" && <NewTableForm run={run} busy={busy} />}
            </div>
          </div>

          <div className="mesas-filters" role="group" aria-label="Filtrar mesas">
            {filters.map(([state, label]) => (
              <button key={state} type="button" className={`mesa-filter-btn ${stateFilter === state ? "active" : ""}`} aria-pressed={stateFilter === state} onClick={() => setStateFilter(state)}>
                {state !== "all" && <span className={`dot dot-${state}`} aria-hidden />} {label}
              </button>
            ))}
          </div>

          {view === "lista"
            ? <TablesList tables={filteredTables} all={tables} ordersOf={ordersOf} user={user} run={run} busy={busy} />
            : (
              <div className="mesas-workspace">
                <div>
                  {!filteredTables.length ? (
                    <p className="workspace-message">No hay mesas que coincidan con este filtro.</p>
                  ) : (
                    visibleZones.map(zone => (
                      <section key={zone} className="mesas-zone" aria-label={zone}>
                        <h3>{zone}</h3>
                        <div className="mesas-grid">
                          {filteredTables.filter(table => table.zone === zone).map(table => {
                            const st = stateOf(table);
                            const tableWaiter = table.attentions[0]?.waiter.name;
                            return (
                              <button key={table.id} type="button" className={`mesa-tile mesa-${st}`} aria-pressed={selected.id === table.id} aria-controls="mesa-detalle"
                                onClick={() => { setSelectedId(table.id); onSelect?.(table.id); }}>
                                <span className="mesa-tile-name"><Armchair size={18} aria-hidden /> Mesa {table.name}</span>
                                <span className="mesa-tile-state">
                                  <span className={`dot dot-${st}`} aria-hidden /> {stateLabel[st]}
                                  {tableWaiter ? ` · ${tableWaiter.split(" ")[0]}` : ""}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    ))
                  )}
                </div>

                <aside id="mesa-detalle" className="mesa-detail surface" aria-labelledby="mesa-detalle-titulo">
                  <div className="mesa-detail-heading">
                    <h2 id="mesa-detalle-titulo"><Armchair size={22} aria-hidden /> Mesa {selected.name}</h2>
                    <div className="row-actions">
                      <span className="badge">{stateLabel[stateOf(selected)]}</span>
                      <TableMenu table={selected} tables={tables} user={user} run={run} busy={busy} resolved={resolvedFor(selectedOrders)} primaryVisible />
                    </div>
                  </div>
                  <p className="mesa-detail-meta"><Users size={15} aria-hidden /> {selected.seats} {selected.seats === 1 ? "asiento" : "asientos"} <span>· {selected.zone}</span></p>
                  {selected.attentions[0] && <p className="mesa-detail-meta">Mozo: {selected.attentions[0].waiter.name}</p>}
                  {selected.attentions[0] && <p className="mesa-detail-meta">Cuenta: {accountStatusLabels[selected.attentions[0].status] ?? selected.attentions[0].status}</p>}
                  {selected.attentions[0] && <TableOrders orders={selectedOrders} onCollect={["ADMIN", "CASHIER"].includes(user.role) ? onCollect : undefined} />}
                  <PrimaryAction table={selected} user={user} run={run} busy={busy} resolved={resolvedFor(selectedOrders)} />
                </aside>
              </div>
            )}
        </>
      )}
    </>
  );
}

/** La acción principal de la mesa queda a la vista; las demás viven en el menú «⋮». */
function PrimaryAction({ table, user, run, busy, resolved }: { table: Table; user: User; run: Run; busy: boolean; resolved: boolean }) {
  const { attention, canServe, own } = tableRights(table, user);
  return (
    <div className="mesa-actions">
      {canServe && stateOf(table) === "libre" && (
        <Button className="capsule button-primary" disabled={busy} onClick={() => void run(() => mutation(`tables/${table.id}/open`, {}), `Mesa ${table.name}: atención abierta.`)}>
          Abrir atención
        </Button>
      )}
      {canServe && attention && own && attention.status === "OPEN" && (
        <Button asChild className="capsule button-primary">
          {/* Enlace normal (no <Link>): el servidor valida la mesa y redirige a la carta con su QR. */}
          <a href={`/api/v1/tables/${table.id}/take-order`}>Tomar pedido</a>
        </Button>
      )}
      {canCloseTable(table, user, resolved) && (
        <Button className="capsule" variant="outline" disabled={busy} onClick={() => closeTable(table, run)}>{closeLabel(user)}</Button>
      )}
      {!table.active && <p className="mesa-close-note small-note">Mesa desactivada: actívala desde su menú «⋮» para usar su QR o abrir atención.</p>}
      {attention && !resolved && ["ADMIN", "CASHIER"].includes(user.role) && <p className="mesa-close-note small-note">Cierre pendiente de entrega o pago</p>}
    </div>
  );
}

/** Vista de lista: todas las mesas filtradas en una tabla, con su menú «⋮». */
function TablesList({ tables, all, ordersOf, user, run, busy }: { tables: Table[]; all: Table[]; ordersOf: (table: Table) => Order[]; user: User; run: Run; busy: boolean }) {
  const paged = usePaged(tables, 15);
  return (
    <section className="surface" aria-labelledby="mesas-lista">
      <h3 id="mesas-lista" className="sr-only">Lista de mesas</h3>
      <div className="table-scroll">
      <table>
        <thead><tr><th>Mesa</th><th className="hide-narrow">Zona</th><th className="numeric hide-narrow">Asientos</th><th>Estado</th><th className="hide-narrow">Mozo</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          {paged.pageItems.map(table => {
            const st = stateOf(table);
            return (
              <tr key={table.id}>
                <td><strong>{table.name}</strong><small className="show-narrow">{table.zone} · {table.seats} asientos{table.attentions[0]?.waiter.name ? ` · ${table.attentions[0].waiter.name}` : ""}</small></td>
                <td className="hide-narrow">{table.zone}</td>
                <td className="numeric hide-narrow">{table.seats}</td>
                <td><span className="mesa-tile-state"><span className={`dot dot-${st}`} aria-hidden /> {stateLabel[st]}</span></td>
                <td className="hide-narrow">{table.attentions[0]?.waiter.name ?? "—"}</td>
                <td><div className="row-actions"><TableMenu table={table} tables={all} user={user} run={run} busy={busy} resolved={resolvedFor(ordersOf(table))} /></div></td>
              </tr>
            );
          })}
          {!paged.total && <tr><td colSpan={6}>No hay mesas que coincidan con este filtro.</td></tr>}
        </tbody>
      </table>
      </div>
      <Pagination {...paged} onPage={paged.setPage} label="mesas" />
    </section>
  );
}

/** Pedidos de la atención: cada pedido con sus comandas, saldo exacto y acceso directo a precuenta. */
function TableOrders({ orders, onCollect }: { orders: Order[]; onCollect?: (accountKey: string) => void }) {
  const accounts = [...new Set(orders.map(o => o.accountId))].map(id =>
    orders.filter(o => o.accountId === id).sort((a, b) => a.round - b.round)
  );
  return (
    <section className="mesa-orders" aria-label="Pedidos de la atención">
      <h3><ClipboardList size={17} aria-hidden /> Pedidos de la atención</h3>
      {accounts.length ? accounts.map(group => {
        const { billable, due } = accountTotals(group);
        return (
          <article key={group[0].accountId} className="mesa-account">
            <div className="mesa-order-heading">
              <strong>Pedido #{group[0].accountNumber}</strong>
              {group.length === 1 && <span className={`badge status-${group[0].status.toLowerCase()}`}>{statusLabels[group[0].status] ?? group[0].status}</span>}
            </div>
            {group.map(order => (
              <div key={order.id} className={group.length > 1 ? "mesa-round" : undefined}>
                {group.length > 1 && (
                  <div className="mesa-order-heading">
                    <span>Comanda {order.round}</span>
                    <span className={`badge status-${order.status.toLowerCase()}`}>{statusLabels[order.status] ?? order.status}</span>
                  </div>
                )}
                <ul>
                  {order.items.map(item => <li key={item.id}><span>{item.name}</span><span>× {item.quantity}</span></li>)}
                </ul>
              </div>
            ))}
            {billable.length > 0 && (
              <div className="mesa-account-foot">
                <span>Saldo: <strong>{money(due / 100)}</strong></span>
                <Link className="text-link mesa-ticket-link" href={`/panel/ticket/${group[0].id}?tipo=precuenta`}>
                  <Printer size={13} aria-hidden /> Precuenta
                </Link>
                {onCollect && due > 0 && (
                  <Button className="button-primary" onClick={() => onCollect(accountKey(group[0]))}>Cobrar en caja</Button>
                )}
              </div>
            )}
          </article>
        );
      }) : <p className="small-note">No hay pedidos visibles para esta atención.</p>}
    </section>
  );
}

/** Alta de mesa en ventana flotante. */
function NewTableForm({ run, busy }: { run: Run; busy: boolean }) {
  return (
    <PanelButton label="Agregar una mesa" title="Nueva mesa" description="Se genera su código QR al guardarla." modal variant="default" className="button-primary">
      {close => (
        <TableForm busy={busy} onCancel={close} submitLabel="Agregar mesa y generar QR"
          onSubmit={values => void run(async () => { await mutation("tables", values); close(); }, `Mesa ${values.name} creada con su QR.`)} />
      )}
    </PanelButton>
  );
}
