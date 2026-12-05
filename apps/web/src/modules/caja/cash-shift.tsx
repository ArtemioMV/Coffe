"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, dateTime, mutation } from "@/lib/client";
import { paymentMethods } from "./payment-form";

type Shift = { id: string; version: number; opening: string; openedAt: string };

/**
 * Turno de caja: apertura con fondo inicial (obligatoria para cobrar) y cierre con arqueo por medio de pago.
 * El arqueo es a ciegas: se cuenta primero y el sistema muestra después la diferencia.
 */
export function CashShiftPanel({ onShift }: { onShift?: (open: boolean) => void }) {
  const [shift, setShift] = useState<Shift | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [result, setResult] = useState<Record<string, string> | null>(null);
  const key = useRef("");

  useEffect(() => {
    api<{ shift: Shift | null }>("cash/shifts")
      .then(r => { setShift(r.shift); setLoaded(true); })
      .catch(e => setError(e.message));
  }, []);
  useEffect(() => { if (loaded) onShift?.(Boolean(shift)); }, [shift, loaded, onShift]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (!shift) {
        key.current ||= crypto.randomUUID();
        const opened = await mutation<Shift>("cash/shifts", { opening: String(data.get("opening")) }, "POST", { "Idempotency-Key": key.current });
        setShift(opened);
        setResult(null);
        key.current = "";
      } else {
        const counted = Object.fromEntries(paymentMethods.map(m => [m.value, String(data.get(m.value) || "0.00")]));
        const closed = await mutation<{ difference: Record<string, string> }>(`cash/shifts/${shift.id}/close`, { version: shift.version, counted });
        setResult(closed.difference);
        setShift(null);
        setClosing(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`surface cash-shift ${shift ? "is-open" : "is-closed"}`} aria-labelledby="turno-titulo">
      <div className="cash-shift-head">
        <div>
          <h2 id="turno-titulo">Turno de caja</h2>
          {loaded && (
            <p>
              {shift
                ? <>Abierto desde {dateTime(shift.openedAt)} · fondo inicial <strong>{money(shift.opening)}</strong></>
                : "Sin turno abierto. Ábrelo con el fondo inicial para poder cobrar."}
            </p>
          )}
          {!loaded && !error && <p>Cargando turno…</p>}
        </div>
        {shift && !closing && <Button variant="outline" onClick={() => setClosing(true)}>Cerrar turno y arquear</Button>}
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

      {shift && closing && (
        <form onSubmit={submit}>
          <p className="small-note">Cuenta lo que hay en caja por cada medio. Al confirmar verás la diferencia con lo registrado.</p>
          <div className="form-grid">
            {paymentMethods.map(m => (
              <label key={m.value}>
                {m.label} contado (S/)
                <input name={m.value} type="number" inputMode="decimal" min="0" step="0.01" defaultValue="0.00" required />
              </label>
            ))}
          </div>
          <div className="order-actions">
            <Button className="button-primary" disabled={busy}>Confirmar cierre</Button>
            <Button type="button" variant="ghost" onClick={() => setClosing(false)}>Seguir con el turno</Button>
          </div>
        </form>
      )}

      {result && (
        <div role="status" className="cash-arqueo">
          <h3>Diferencia del arqueo</h3>
          <dl>
            {paymentMethods.map(m => (
              <div key={m.value} className={Number(result[m.value]) === 0 ? "" : "is-off"}>
                <dt>{m.label}</dt>
                <dd>{money(result[m.value])}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
