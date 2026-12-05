"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Armchair, ClipboardList, Printer, Users } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, dateTime, mutation, type Order, type Table, type User } from "@/lib/client";
import { cents, money, statusLabels } from "@restaurant/contracts";
import { PanelButton } from "@/components/side-panel";
import { TableTransfer } from "./table-transfer";

type Run = (task: () => Promise<unknown>) => Promise<void>;
type Props = { tables: Table[]; orders: Order[]; user: User; run: Run; busy: boolean; initialTableId?: string | null; onSelect?: (id: string) => void };

type State = "libre" | "atencion" | "inactiva";
const stateLabel: Record<State, string> = { libre: "Libre", atencion: "En atención", inactiva: "Desactivada" };
const stateOf = (table: Table): State => (!table.active ? "inactiva" : table.attentions[0] ? "atencion" : "libre");

export function TablesView({ tables, orders, user, run, busy, initialTableId = null, onSelect }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(initialTableId);
  const [stateFilter, setStateFilter] = useState<"all" | State>("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [qrId, setQrId] = useState<string | null>(null);

  const allZones = [...new Set(tables.map(table => table.zone))];
  const filteredTables = tables.filter(
    table => (stateFilter === "all" || stateOf(table) === stateFilter) && (zoneFilter === "all" || table.zone === zoneFilter)
  );
  const visibleZones = [...new Set(filteredTables.map(table => table.zone))];

  const selected = filteredTables.find(table => table.id === selectedId) ?? filteredTables[0] ?? tables.find(table => table.id === selectedId) ?? tables[0];
  const attention = selected?.attentions[0];
  const selectedOrders = attention ? orders.filter(order => order.attentionId === attention.id) : [];

  const counts = {
    all: tables.length,
    libre: tables.filter(t => stateOf(t) === "libre").length,
    atencion: tables.filter(t => stateOf(t) === "atencion").length
  };

  return (
    <>
      {user.role === "ADMIN" && <NewTableForm run={run} busy={busy} />}
      {!selected ? <p className="empty-state">Todavía no hay mesas registradas.</p> : (
        <div className="mesas-workspace">
          <div>
            <div className="mesas-overview">
              <h2>Estado de mesas</h2>
              <ul className="mesas-legend" aria-label="Estados de mesa">
                {(Object.keys(stateLabel) as State[]).map(state => (
                  <li key={state}><span className={`dot dot-${state}`} aria-hidden />{stateLabel[state]}</li>
                ))}
              </ul>
            </div>

            <div className="mesas-filters" role="group" aria-label="Filtrar mesas">
              <button
                type="button"
                className={`mesa-filter-btn ${stateFilter === "all" ? "active" : ""}`}
                onClick={() => setStateFilter("all")}
              >
                Todas ({counts.all})
              </button>
              <button
                type="button"
                className={`mesa-filter-btn ${stateFilter === "libre" ? "active" : ""}`}
                onClick={() => setStateFilter("libre")}
              >
                <span className="dot dot-libre" aria-hidden /> Libres ({counts.libre})
              </button>
              <button
                type="button"
                className={`mesa-filter-btn ${stateFilter === "atencion" ? "active" : ""}`}
                onClick={() => setStateFilter("atencion")}
              >
                <span className="dot dot-atencion" aria-hidden /> En atención ({counts.atencion})
              </button>

              {allZones.length > 1 && (
                <select
                  aria-label="Filtrar por zona"
                  className="mesa-zone-select"
                  value={zoneFilter}
                  onChange={e => setZoneFilter(e.target.value)}
                >
                  <option value="all">Todas las zonas</option>
                  {allZones.map(z => <option key={z} value={z}>{z}</option>)}
                </select>
              )}
            </div>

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
                        <button
                          key={table.id}
                          type="button"
                          className={`mesa-tile mesa-${st}`}
                          aria-pressed={selected.id === table.id}
                          aria-controls="mesa-detalle"
                          onClick={() => { setSelectedId(table.id); setQrId(null); onSelect?.(table.id); }}
                        >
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
              <span className="badge">{stateLabel[stateOf(selected)]}</span>
            </div>
            <p className="mesa-detail-meta"><Users size={15} aria-hidden /> {selected.seats} {selected.seats === 1 ? "asiento" : "asientos"} <span>· {selected.zone}</span></p>
            {attention && <p className="mesa-detail-meta">Mozo: {attention.waiter.name}</p>}
            {attention && <p className="mesa-detail-meta">Cuenta: {({ OPEN: "Abierta", BILL_REQUESTED: "Por pagar", PAID: "Pagada", CLOSED: "Cerrada" } as Record<string, string>)[attention.status]}</p>}
            <TableOrders orders={selectedOrders} />
            {attention && (["ADMIN", "SUPERVISOR"].includes(user.role) || (user.role === "WAITER" && attention.waiterId === user.id)) && <TableTransfer table={selected} tables={tables} user={user} run={run} busy={busy} />}
            {selected.recentAttentions?.length > 0 && (
              <PanelButton label="Historial de la mesa" title={`Mesa ${selected.name} · últimas atenciones`} modal variant="ghost">
                <ul className="feedback-list">{selected.recentAttentions.map(entry => (
                  <li key={entry.id}>{entry.waiter.name} · {dateTime(entry.openedAt)} – {dateTime(entry.closedAt)}</li>
                ))}</ul>
              </PanelButton>
            )}
            <TableActions
              resolved={selectedOrders.every(o => ["CANCELLED", "REJECTED", "DELIVERED"].includes(o.status)) && selectedOrders.reduce((s, o) => s + (["CANCELLED", "REJECTED"].includes(o.status) ? 0 : cents(o.total)) - cents(o.paid), 0) + cents(selectedOrders[0]?.accountTip ?? "0") - cents(selectedOrders[0]?.accountDiscount ?? "0") === 0}
              table={selected}
              user={user}
              run={run}
              busy={busy}
              onQr={() => setQrId(prev => prev === selected.id ? null : selected.id)}
            />
            {qrId === selected.id && selected.active && <QrPreview table={selected} onClose={() => setQrId(null)} />}
          </aside>
        </div>
      )}
    </>
  );
}

const BILLABLE = ["PENDING", "PREPARING", "READY", "DELIVERED"];

/** Pedidos de la atención: cada pedido con sus comandas, saldo exacto y acceso directo a precuenta. */
function TableOrders({ orders }: { orders: Order[] }) {
  const accounts = [...new Set(orders.map(o => o.accountId))].map(id =>
    orders.filter(o => o.accountId === id).sort((a, b) => a.round - b.round)
  );
  return (
    <section className="mesa-orders" aria-label="Pedidos de la atención">
      <h3><ClipboardList size={17} aria-hidden /> Pedidos de la atención</h3>
      {accounts.length ? accounts.map(group => {
        const billable = group.filter(o => BILLABLE.includes(o.status));
        const due = billable.length ? Math.max(0, billable.reduce((sum, o) => sum + cents(o.total) - cents(o.paid), 0) - cents(group[0].accountDiscount ?? "0") + cents(group[0].accountTip ?? "0")) : 0;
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
            {group.some(o => !["CANCELLED", "REJECTED"].includes(o.status)) && (
              <div className="mesa-account-foot">
                <span>Saldo: <strong>{money(due / 100)}</strong></span>
                {billable.length > 0 && (
                  <Link className="text-link mesa-ticket-link" href={`/panel/ticket/${group[0].id}?tipo=precuenta`}>
                    <Printer size={13} aria-hidden /> Precuenta
                  </Link>
                )}
              </div>
            )}
          </article>
        );
      }) : <p className="small-note">No hay pedidos visibles para esta atención.</p>}
    </section>
  );
}

function GuestCode({ attentionId }: { attentionId: string }) {
  const [result, setResult] = useState<{ code: string } | { error: string }>();
  useEffect(() => {
    const controller = new AbortController();
    api<{ code: string }>(`accounts/${attentionId}/guest-code`, { signal: controller.signal })
      .then(setResult)
      .catch(error => { if (!controller.signal.aborted) setResult({ error: error.message }); });
    return () => controller.abort();
  }, [attentionId]);
  if (!result) return <p role="status">Consultando código…</p>;
  if ("error" in result) return <p role="alert">{result.error}</p>;
  return <><p>Compártelo con los clientes de esta mesa para que vean y puedan pedir su cuenta desde la carta.</p><p><strong aria-label="Código de visita">{result.code}</strong></p></>;
}

function TableActions({ table, user, run, busy, onQr, resolved }: {
  resolved: boolean;
  table: Table;
  user: User;
  run: Run;
  busy: boolean;
  onQr: () => void;
}) {
  const state = stateOf(table);
  const attention = table.attentions[0];
  const own = ["ADMIN", "SUPERVISOR"].includes(user.role) || attention?.waiterId === user.id;
  const canServe = ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role);

  return (
    <div className="mesa-actions">
      {canServe && state === "libre" && (
        <Button className="capsule button-primary" disabled={busy} onClick={() => void run(() => mutation(`tables/${table.id}/open`, {}))}>
          Abrir atención
        </Button>
      )}
      {canServe && attention && own && attention.status === "OPEN" && (
        <Button asChild className="capsule button-primary">
          {/* Enlace normal (no <Link>): el servidor valida la mesa y redirige a la carta con su QR. */}
          <a href={`/api/v1/tables/${table.id}/take-order`}>Tomar pedido</a>
        </Button>
      )}
      {canServe && attention && own && (
        <PanelButton key={attention.id} label="Código de visita" title={`Código de visita · Mesa ${table.name}`} modal className="capsule">
          <GuestCode attentionId={attention.id} />
        </PanelButton>
      )}
      {attention && own && canServe && ["OPEN", "BILL_REQUESTED"].includes(attention.status) && (
        <Button variant="outline" className="capsule" disabled={busy} onClick={() => void run(() => mutation(`accounts/${attention.id}/${attention.status === "OPEN" ? "request-bill" : "reopen"}`, { version: attention.version }))}>
          {attention.status === "OPEN" ? "Pedir cuenta" : "Reabrir cuenta"}
        </Button>
      )}
      {attention && (["ADMIN", "SUPERVISOR", "CASHIER"].includes(user.role) || (user.role === "WAITER" && own)) && (
        resolved && <Button variant="outline" className="capsule" disabled={busy} onClick={() => void run(() => mutation(`tables/${table.id}/close`, { attentionId: attention.id }))}>
          {user.role === "WAITER" ? "Liberar mesa" : "Cerrar atención"}
        </Button>
      )}
      {canServe && table.active && (
        <Button variant="outline" className="capsule" onClick={onQr}>Ver QR</Button>
      )}
      {user.role === "ADMIN" && (
        <>
          {!attention && (
            <Button
              variant="outline"
              className="capsule"
              disabled={busy}
              onClick={() => void run(() => mutation(`tables/${table.id}`, { active: !table.active }, "PATCH"))}
            >
              {table.active ? "Desactivar" : "Activar"}
            </Button>
          )}
          {table.active && (
            <Button
              variant="outline"
              className="capsule"
              disabled={busy}
              onClick={() => {
                const msg = attention
                  ? "Hay una atención abierta en esta mesa. Si renuevas el QR ahora, el código impreso actual dejará de funcionar de inmediato. ¿Generar uno nuevo?"
                  : "El QR anterior dejará de funcionar. ¿Generar uno nuevo?";
                if (confirm(msg)) void run(() => mutation(`tables/${table.id}/rotate-qr`, {}));
              }}
            >
              Renovar QR
            </Button>
          )}
        </>
      )}
      {!table.active && <p className="mesa-close-note small-note">Mesa desactivada: actívala para usar su código QR o abrir atención.</p>}
      {attention && !resolved && ["ADMIN", "CASHIER"].includes(user.role) && <p className="mesa-close-note small-note">Cierre pendiente de entrega o pago</p>}
    </div>
  );
}

/** Alta de mesa en ventana flotante (antes era un acordeón). */
function NewTableForm({ run, busy }: { run: Run; busy: boolean }) {
  return (
    <div className="section-actions">
      <PanelButton label="Agregar una mesa" title="Nueva mesa" description="Se genera su código QR al guardarla." modal variant="default" className="button-primary">
        {close => (
          <form
            onSubmit={e => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                await mutation("tables", { ...data, seats: Number(data.seats) });
                close();
              });
            }}
          >
            <label>
              Nombre o número
              <input name="name" required maxLength={40} placeholder="Ej.: Terraza 5" />
            </label>
            <div className="form-grid">
              <label>
                Zona
                <input name="zone" defaultValue="Jardín" required maxLength={60} />
              </label>
              <label>
                Asientos
                <input name="seats" type="number" min="1" max="50" defaultValue="4" required />
              </label>
            </div>
            <div className="order-actions">
              <Button className="button-primary" disabled={busy}>Agregar mesa y generar QR</Button>
              <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
            </div>
          </form>
        )}
      </PanelButton>
    </div>
  );
}

function QrPreview({ table, onClose }: { table: Table; onClose: () => void }) {
  return (
    <section className="qr-sheet mesa-qr" aria-label={`QR de la mesa ${table.name}`}>
      <span className="eyebrow">Bienvenido a tu mesa</span>
      <h2>Mesa {table.name}</h2>
      <p>Escanea, elige y envía tu pedido. Tu mozo lo confirmará antes de enviarlo a cocina.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- SVG generado por la API */}
      <img src={`/api/v1/tables/${table.id}/qr`} width={210} height={210} alt={`Código QR para pedir en la mesa ${table.name}`} />
      <div className="order-actions qr-actions">
        <Button asChild variant="outline">
          <Link href={`/panel/mesas/${table.id}`}>Abrir hoja para imprimir</Link>
        </Button>
        <Button variant="ghost" onClick={onClose}>Cerrar QR</Button>
      </div>
    </section>
  );
}
