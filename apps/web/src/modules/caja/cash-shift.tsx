"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, ApiError, dateTime, mutation } from "@/lib/client";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Pagination } from "@/components/pagination";
import { DisclosureSummary } from "@/components/disclosure-summary";
import { toast } from "@/components/toast";
import { paymentMethods } from "./labels";

type Amounts = Record<string, string>;
type Shift = { id: string; version: number; opening: string; openedAt: string; expected: Amounts };
type Reconciliation = Omit<Shift, "version" | "expected"> & {
  closedAt: string; expected: Amounts | null; counted: Amounts | null; difference: Amounts | null; outcome: "BALANCED" | "DIFFERENCE" | "UNAVAILABLE";
};
const outcomeLabel = { BALANCED: "Conforme", DIFFERENCE: "Con diferencia", UNAVAILABLE: "Sin detalle registrado" };

/**
 * Turno de caja: apertura con fondo inicial (obligatoria para cobrar) y cierre con arqueo por medio de pago.
 * El efectivo esperado incluye el fondo y los movimientos netos del turno.
 */
export function CashShiftPanel({ onShift, refresh = 0 }: { onShift?: (open: boolean) => void; refresh?: number }) {
  const [shift, setShift] = useState<Shift | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Shift | null>(null);
  const [result, setResult] = useState<Reconciliation | null>(null);
  const key = useRef("");
  const latestRead = useRef(0);
  const countedId = useId();
  const closing = draft && draft.id === shift?.id ? draft : null;
  const cancelClosing = () => { if (!busy) setDraft(null); };

  useEffect(() => {
    const controller = new AbortController();
    const read = ++latestRead.current;
    api<{ shift: Shift | null }>("cash/shifts", { signal: controller.signal })
      .then(r => {
        if (controller.signal.aborted || read !== latestRead.current) return;
        setShift(r.shift);
        setDraft(previous => previous?.id === r.shift?.id ? previous : null);
        setLoaded(true);
      })
      .catch(e => { if (!controller.signal.aborted && read === latestRead.current) setError(e.message); });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => { if (loaded) onShift?.(Boolean(shift)); }, [shift, loaded, onShift]);

  async function loadShift() {
    const read = ++latestRead.current;
    const { shift: current } = await api<{ shift: Shift | null }>("cash/shifts");
    if (read === latestRead.current) {
      setShift(current);
      setLoaded(true);
    }
    return current;
  }

  async function startClosing() {
    setBusy(true);
    setError("");
    try {
      const current = await loadShift();
      setDraft(current);
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (!shift) {
        key.current ||= crypto.randomUUID();
        await mutation("cash/shifts", { opening: String(data.get("opening")) }, "POST", { "Idempotency-Key": key.current });
        setResult(null);
        toast("Turno de caja abierto.");
        await loadShift()
          .then(() => { key.current = ""; })
          .catch(() => setError("El turno se abrió, pero no se pudo actualizar la vista."));
      } else if (closing) {
        const counted = Object.fromEntries(paymentMethods.map(m => [m.value, String(data.get(m.value) || "0.00")]));
        const closed = await mutation<Reconciliation>(`cash/shifts/${closing.id}/close`, { version: closing.version, counted, expected: closing.expected });
        latestRead.current += 1;
        setResult(closed);
        setShift(null);
        setDraft(null);
        if (closed.outcome === "BALANCED") toast("Turno cerrado. Arqueo conforme.");
        else toast("Turno cerrado con diferencia de arqueo.", "notice", "Consulta el detalle en Caja.");
      }
    } catch (e) {
      toast((e as Error).message, "error");
      if (e instanceof ApiError && e.status === 409) {
        await loadShift().then(current => {
          if (closing) setDraft(current?.id === closing.id ? current : null);
        }).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface cash-shift" aria-labelledby="turno-titulo">
      <div className="cash-shift-head">
        <div>
          <h2 id="turno-titulo">Turno de caja</h2>
          {loaded && (
            <p>
              {shift
                ? <>Abierto desde {dateTime(shift.openedAt)} · fondo inicial <strong>{money(shift.opening)}</strong> · efectivo esperado <strong>{money(shift.expected.EFECTIVO)}</strong></>
                : "Sin turno abierto. Ábrelo con el fondo inicial para poder cobrar."}
            </p>
          )}
          {!loaded && !error && <p>Cargando turno…</p>}
        </div>
        <div className="order-actions">
          <PanelButton label="Mis arqueos" title="Mis arqueos"><ShiftHistory /></PanelButton>
          {shift && <Button variant="outline" disabled={busy} aria-haspopup="dialog" onClick={() => void startClosing()}>Cerrar turno y arquear</Button>}
        </div>
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}

      {loaded && !shift && (
        <form className="form-grid form-grid-inline" onSubmit={submit}>
          <label>
            Fondo inicial en efectivo (S/)
            <input name="opening" type="number" inputMode="decimal" min="0" step="0.01" defaultValue="0.00" required onChange={() => { key.current = ""; }} />
          </label>
          <Button className="button-primary" disabled={busy}>Abrir turno</Button>
        </form>
      )}

      <SidePanel open={Boolean(closing)} onClose={cancelClosing} title="Cerrar turno y arquear" modal
        description="Cuenta el efectivo del cajón, incluido el fondo inicial. Para los demás medios, compara los cobros menos las devoluciones de este turno.">
        {closing && <form key={closing.id} onSubmit={submit}>
          <div className="form-grid">
            {paymentMethods.map(m => (
              <label key={m.value}>
                <span id={`${countedId}-label-${m.value}`}>{m.value === "EFECTIVO" ? "Efectivo contado (S/)" : `${m.label} conciliado (S/)`}</span>
                <input name={m.value} type="number" inputMode="decimal" min={m.value === "EFECTIVO" ? "0" : undefined} step="0.01"
                  defaultValue={closing.expected[m.value] === "0.00" ? "0.00" : ""} aria-labelledby={`${countedId}-label-${m.value}`} aria-describedby={`${countedId}-expected-${m.value}`} required />
                <span id={`${countedId}-expected-${m.value}`} className="small-note">Esperado {money(closing.expected[m.value])}</span>
              </label>
            ))}
          </div>
          <div className="order-actions">
            <Button className="button-primary" disabled={busy}>Confirmar cierre</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={cancelClosing}>Seguir con el turno</Button>
          </div>
        </form>}
      </SidePanel>

      {result && <div role="status"><ReconciliationDetails shift={result} /></div>}
    </section>
  );
}

function ReconciliationDetails({ shift }: { shift: Reconciliation }) {
  return (
    <div className="cash-arqueo">
      <h3>Diferencia del arqueo</h3>
      <p><strong>{outcomeLabel[shift.outcome]}</strong> · {dateTime(shift.closedAt)}</p>
      <p className="small-note">Apertura {dateTime(shift.openedAt)} · fondo inicial {money(shift.opening)}</p>
      {shift.difference && <div className="table-scroll"><table>
        <thead><tr><th scope="col">Medio</th><th scope="col" className="numeric hide-narrow">Esperado</th><th scope="col" className="numeric hide-narrow">Contado</th><th scope="col" className="numeric">Diferencia</th></tr></thead>
        <tbody>{paymentMethods.map(({ value, label }) => {
          const difference = shift.difference?.[value];
          return <tr key={value}><th scope="row">{label}<small className="show-narrow">Esp. {display(shift.expected?.[value])} · Cont. {display(shift.counted?.[value])}</small></th><td className="numeric hide-narrow">{display(shift.expected?.[value])}</td><td className="numeric hide-narrow">{display(shift.counted?.[value])}</td><td className="numeric">{difference !== undefined && Number(difference) !== 0 ? `${Number(difference) < 0 ? "Faltante" : "Sobrante"} ${money(Math.abs(Number(difference)))}` : display(difference)}</td></tr>;
        })}</tbody>
      </table></div>}
    </div>
  );
}

const display = (value?: string) => value === undefined ? "—" : money(value);

function ShiftHistory() {
  const [page, setPage] = useState(1);
  const [history, setHistory] = useState<{ page: number; total: number; pageSize: number; shifts: Reconciliation[] }>();
  const [error, setError] = useState("");
  const group = useId();
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<Omit<NonNullable<typeof history>, "page">>(`cash/shifts/history?page=${page}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setHistory({ ...result, page }); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [page]);
  if (error) return <p role="alert" className="error-banner">{error}</p>;
  if (!history) return <p role="status">Cargando arqueos…</p>;
  if (!history.total) return <p className="empty-state">Todavía no tienes turnos cerrados.</p>;
  return <div aria-busy={history.page !== page}>
    <ul className="feedback-list" aria-label="Turnos cerrados">{history.shifts.map(shift => <li key={shift.id}>
      <details name={group}>
        <DisclosureSummary>{dateTime(shift.closedAt)} · {outcomeLabel[shift.outcome]}</DisclosureSummary>
        <ReconciliationDetails shift={shift} />
      </details>
    </li>)}</ul>
    <Pagination page={history.page} pageCount={Math.ceil(history.total / history.pageSize)} total={history.total} pageSize={history.pageSize} onPage={setPage} label="arqueos" />
  </div>;
}
