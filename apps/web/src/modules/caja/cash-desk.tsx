"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { cents, decimal, money } from "@restaurant/contracts";
import { api, dateTime, type Order, type Run, type User } from "@/lib/client";
import { CashShiftPanel } from "./cash-shift";
import { FinancePanel } from "./finance-panel";
import { AccountTools } from "./account-tools";
import { PaymentForm } from "./payment-form";
import { methodLabel } from "./labels";
import { EqualSplit } from "./equal-split";
import { IssueDocument, type AccountDocument } from "./issue-document";
import { Pagination, usePaged } from "@/components/pagination";
import { DisclosureSummary } from "@/components/disclosure-summary";
import { accountKey, accountStatusLabels, accountTotals, BILLABLE } from "@/modules/cuentas/account-due";

type AccountDetail = {
  id: string; status: string; version: number; tableName: string;
  consumption: string; discount: string; discountReason: string; serviceCharge: string; tip: string;
  total: string; paid: string; due: string; taxRate: string; taxableBase: string; tax: string;
  requestedAt: string | null; openedAt: string;
  payments: { id: string; amount: string; method: string; reference: string; createdAt: string; refunded: string }[];
  documents: AccountDocument[];
};

const statusText = accountStatusLabels;

type Summary = { key: string; attentionId?: string | null; tableName: string; number: number; status: string; since: string; total: number; due: number; awaiting: number; orders: Order[] };

/** Agrupa las comandas por cuenta de mesa y calcula total y saldo en céntimos. */
function summarize(orders: Order[]): Summary[] {
  const groups = new Map<string, Order[]>();
  for (const order of orders) {
    const key = accountKey(order);
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const sorted = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const first = sorted[0];
    const { total, paid, due } = accountTotals(sorted);
    return {
      key, attentionId: first.attentionId, tableName: first.tableName, number: first.accountNumber,
      status: first.accountStatus ?? (total > 0 && paid >= total ? "PAID" : "OPEN"),
      since: first.createdAt, total, due,
      awaiting: sorted.filter(o => o.status === "AWAITING_WAITER").length, orders: sorted
    };
  });
}

/**
 * Pantalla de caja (ARQUITECTURA_RESTAURANTE §13.5): turno, cuentas por cobrar ordenadas por espera,
 * detalle con descuentos, recargo e IGV, cobro mixto con vuelto, división, precuenta y documentos.
 */
export function CashDesk({ orders, user, run, busy, refresh = 0, initialAccount = null }: { orders: Order[]; user: User; run: Run; busy: boolean; refresh?: number; initialAccount?: string | null }) {
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"due" | "paid">("due");
  // «Cobrar en caja» desde Pedidos o Mesas llega con la cuenta ya elegida.
  const [selected, setSelected] = useState<string | null>(initialAccount);

  const all = useMemo(() => summarize(orders).filter(a => a.status !== "CLOSED"), [orders]);
  const isDue = (a: Summary) => a.due > 0 || a.status === "BILL_REQUESTED";
  const dueCount = all.filter(isDue).length, paidCount = all.filter(a => !isDue(a) && a.total > 0).length;
  const accounts = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("es");
    return all
      // La cuenta que se está atendiendo no desaparece al saldarla: caja sigue ahí para emitir el comprobante.
      .filter(a => a.key === selected || (view === "due" ? isDue(a) : !isDue(a) && a.total > 0))
      .filter(a => !term || `mesa ${a.tableName} ${a.number}`.toLocaleLowerCase("es").includes(term))
      // Primero quien pidió la cuenta, luego por antigüedad.
      .sort((a, b) => Number(b.status === "BILL_REQUESTED") - Number(a.status === "BILL_REQUESTED") || a.since.localeCompare(b.since));
  }, [all, query, view, selected]);

  const paged = usePaged(accounts, 8);
  const current = accounts.find(a => a.key === selected) ?? accounts[0] ?? null;
  const pendingTotal = all.filter(a => a.due > 0).reduce((sum, a) => sum + a.due, 0);

  return (
    <div className="cash-desk">
      <CashShiftPanel onShift={setShiftOpen} refresh={refresh} />

      <div className="cash-layout">
        <section className="surface cash-list" aria-labelledby="cuentas-titulo">
          <div className="cash-list-head">
            <h2 id="cuentas-titulo">Cuentas por cobrar</h2>
            <p>{(n => `${n} ${n === 1 ? "mesa" : "mesas"}`)(all.filter(a => a.due > 0).length)} · {money(decimal(pendingTotal))}</p>
          </div>
          <fieldset className="choice-group" aria-label="Mostrar cuentas">
            <label className="choice"><input type="radio" name="cash-view" checked={view === "due"} onChange={() => { setView("due"); setSelected(null); }} />Por cobrar ({dueCount})</label>
            <label className="choice"><input type="radio" name="cash-view" checked={view === "paid"} onChange={() => { setView("paid"); setSelected(null); }} />Pagadas por cerrar ({paidCount})</label>
          </fieldset>
          <label className="search-field">
            <Search aria-hidden />
            <span className="sr-only">Buscar por mesa o número de pedido</span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar mesa o pedido" />
          </label>

          {!accounts.length ? (
            <p className="empty-state">{query ? `Ninguna mesa coincide con «${query}».` : view === "due" ? "No hay cuentas por cobrar ahora." : "No hay cuentas pagadas esperando cierre."}</p>
          ) : (
            <>
            <ul className="cash-accounts">
              {paged.pageItems.map(a => (
                <li key={a.key}>
                  <button type="button" aria-pressed={current?.key === a.key} onClick={() => setSelected(a.key)}>
                    <span className="cash-account-main">
                      <strong>Mesa {a.tableName}</strong>
                      <span>Pedido #{a.number} · desde {dateTime(a.since)}</span>
                    </span>
                    <span className="cash-account-side">
                      <strong>{money(decimal(a.due))}</strong>
                      <span className={`cash-status status-${a.status.toLowerCase()}`}>{statusText[a.status] ?? a.status}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination {...paged} onPage={paged.setPage} label="cuentas" />
            </>
          )}
        </section>

        {current
          // Al cobrar o emitir, la cuenta queda fijada en pantalla aunque deje de estar «por cobrar».
          ? <AccountPanel key={current.key} summary={current} orders={orders} user={user} busy={busy} shiftOpen={shiftOpen}
              run={(task, success) => { setSelected(current.key); return run(task, success); }} />
          // Sin cuentas no hay nada que elegir: la lista ya lo dice y no se repite en una tarjeta vacía.
          : accounts.length > 0 && <section className="surface cash-detail"><p className="empty-state">Elige una cuenta para ver su detalle y cobrar.</p></section>}
      </div>

      <FinancePanel user={user} refresh={refresh} onMutate={() => void run(async () => {}, false)} />
    </div>
  );
}

function AccountPanel({ summary, orders, user, run, busy, shiftOpen }: { summary: Summary; orders: Order[]; user: User; run: Run; busy: boolean; shiftOpen: boolean | null }) {
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<{ amount: string; nonce: number } | undefined>();

  // Se vuelve a leer el detalle cada vez que cambian las comandas (pagos, nuevas comandas, descuentos).
  useEffect(() => {
    if (!summary.attentionId) return;
    let active = true;
    api<AccountDetail>(`accounts/${summary.attentionId}`)
      .then(data => { if (active) { setDetail(data); setError(""); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [summary.attentionId, orders]);

  const billable = summary.orders.filter(o => BILLABLE.includes(o.status));
  const lines = billable.flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED"].includes(i.status));
  const pagedLines = usePaged(lines, 10);
  const pagedPayments = usePaged(detail?.payments ?? [], 8);
  const payTarget = billable[0] ?? summary.orders[0];
  const dueCents = detail ? cents(detail.due) : summary.due;
  const taxPercent = detail ? Math.round(Number(detail.taxRate) * 1000) / 10 : null;
  const canCollect = ["ADMIN", "CASHIER"].includes(user.role) && dueCents > 0 && billable.length > 0;

  return (
    <section className="surface cash-detail" aria-labelledby="cuenta-titulo">
      <div className="cash-detail-head">
        <div>
          <h2 id="cuenta-titulo">Mesa {summary.tableName}</h2>
          <p>Pedido #{summary.number}{detail?.requestedAt ? ` · pidió la cuenta ${dateTime(detail.requestedAt)}` : ""}</p>
        </div>
        <span className={`cash-status status-${summary.status.toLowerCase()}`}>{statusText[summary.status] ?? summary.status}</span>
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}
      {summary.awaiting > 0 && (
        <p className="info-banner">{summary.awaiting === 1 ? "Hay 1 comanda" : `Hay ${summary.awaiting} comandas`} por confirmar del mozo; no suman a la cuenta hasta que la confirme.</p>
      )}

      <div className="table-scroll">
      <table className="cash-lines">
        <caption className="sr-only">Consumo de la mesa</caption>
        <thead><tr><th scope="col">Plato</th><th scope="col">Cant.</th><th scope="col">Importe</th></tr></thead>
        <tbody>
          {pagedLines.pageItems.map(item => (
            <tr key={item.id}>
              <td>{item.name}{!!item.modifiers?.length && <small>{item.modifiers.map(m => m.name).join(" · ")}</small>}</td>
              <td>{item.quantity}</td>
              <td>{money(decimal(cents(item.price) * item.quantity))}</td>
            </tr>
          ))}
          {!lines.length && <tr><td colSpan={3}>Aún no hay consumo confirmado.</td></tr>}
        </tbody>
      </table>
      </div>
      <Pagination {...pagedLines} onPage={pagedLines.setPage} label="platos de la cuenta" />

      {detail && (
        <dl className="cash-totals">
          <div><dt>Consumo</dt><dd>{money(detail.consumption)}</dd></div>
          {Number(detail.discount) > 0 && <div><dt>Descuento{detail.discountReason ? ` (${detail.discountReason})` : ""}</dt><dd>− {money(detail.discount)}</dd></div>}
          {Number(detail.serviceCharge) > 0 && <div><dt>Recargo de servicio</dt><dd>{money(detail.serviceCharge)}</dd></div>}
          {Number(detail.tip) > 0 && <div><dt>Propina</dt><dd>{money(detail.tip)}</dd></div>}
          <div className="is-total"><dt>Total</dt><dd>{money(detail.total)}</dd></div>
          <div className="is-note"><dt>IGV incluido ({taxPercent} %)</dt><dd>{money(detail.tax)}</dd></div>
          {Number(detail.paid) > 0 && <div><dt>Pagado</dt><dd>{money(detail.paid)}</dd></div>}
          <div className="is-due"><dt>Saldo por cobrar</dt><dd>{money(detail.due)}</dd></div>
        </dl>
      )}

      {pagedPayments.total > 0 && (
        <details className="cash-payments">
          <DisclosureSummary>Pagos registrados ({pagedPayments.total})</DisclosureSummary>
          <ul aria-label="Pagos de la cuenta">
            {pagedPayments.pageItems.map(p => (
              <li key={p.id}>
                <span>{methodLabel(p.method)}{p.reference ? ` · ${p.reference}` : ""}</span>
                <span>{dateTime(p.createdAt)}</span>
                <strong>{money(p.amount)}{Number(p.refunded) > 0 ? ` (devuelto ${money(p.refunded)})` : ""}</strong>
              </li>
            ))}
          </ul>
          <Pagination {...pagedPayments} onPage={pagedPayments.setPage} label="pagos" />
        </details>
      )}

      {/* Todas las acciones de la cuenta en una fila; el cobro va debajo. Antes estaban repartidas arriba y abajo del formulario. */}
      <div className="order-actions">
        {billable.length > 0 && (
          <Button asChild variant="outline">
            <Link href={`/panel/ticket/${payTarget.id}?tipo=precuenta`}>Imprimir precuenta</Link>
          </Button>
        )}
        {detail && Number(detail.paid) > 0 && (
          <Button asChild variant="outline">
            <Link href={`/panel/ticket/${payTarget.id}?tipo=ticket`}>Imprimir ticket de pago</Link>
          </Button>
        )}
        {canCollect && shiftOpen !== false && <EqualSplit dueCents={dueCents} onPick={amount => setPreset({ amount, nonce: Date.now() })} />}
        <AccountTools group={summary.orders} user={user} run={run} busy={busy} />
      </div>

      {detail && summary.attentionId && ["ADMIN", "CASHIER"].includes(user.role) && cents(detail.due) === 0 && cents(detail.total) > 0 && (
        <IssueDocument accountId={summary.attentionId} amountCents={cents(detail.total) - cents(detail.tip)} documents={detail.documents} run={run} busy={busy} />
      )}

      {canCollect && (
        shiftOpen === false
          ? <p className="info-banner">Abre tu turno de caja (arriba) para registrar cobros.</p>
          : <PaymentForm orderId={payTarget.id} dueCents={dueCents} run={run} busy={busy} preset={preset} />
      )}
    </section>
  );
}
