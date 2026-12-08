"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { cents, decimal, money } from "@restaurant/contracts";
import { api, ApiError, mutation, type Run } from "@/lib/client";
import { paymentMethods } from "./labels";

const valid = (value: string) => /^\d{1,6}(\.\d{1,2})?$/.test(value);

/**
 * Cobro de un pago ya verificado sobre la cuenta completa (el servidor lo reparte entre sus comandas).
 * Pagos mixtos: se registra un pago por medio; tras cada uno el importe sugerido pasa al nuevo saldo.
 * `inline`: siempre abierto (pantalla de caja). Sin `inline`, se despliega con un botón (tarjetas de pedidos).
 */
export function PaymentForm({ orderId, dueCents, run, busy, inline = false, preset }: {
  orderId: string; dueCents: number; run: Run; busy: boolean; inline?: boolean;
  /** Importe propuesto desde fuera (p. ej. una parte de la división en partes iguales). `nonce` fuerza re-aplicarlo. */
  preset?: { amount: string; nonce: number };
}) {
  const [show, setShow] = useState(inline);
  const [method, setMethod] = useState("EFECTIVO");
  const [balance, setBalance] = useState(dueCents);
  const [amount, setAmount] = useState(decimal(dueCents));
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    setBalance(dueCents);
    setAmount(decimal(dueCents));
    setReceived("");
    setReference("");
    key.current = crypto.randomUUID();
  }, [orderId, dueCents]);

  useEffect(() => {
    if (!preset) return;
    setShow(true);
    setAmount(preset.amount);
    setReceived("");
    key.current = crypto.randomUUID();
  }, [preset]);

  const amountCents = valid(amount) ? cents(amount) : 0;
  const receivedCents = valid(received) ? cents(received) : null;
  const change = receivedCents !== null ? receivedCents - amountCents : null;
  const needsReference = method !== "EFECTIVO";
  const tooMuch = amountCents > balance;
  const shortCash = method === "EFECTIVO" && receivedCents !== null && receivedCents < amountCents;

  async function liveBalance() {
    return cents((await api<{ due: string }>(`orders/${orderId}/payment-balance`)).due);
  }

  async function exact() {
    setChecking(true);
    setMessage("");
    try {
      const due = await liveBalance();
      const value = !amountCents || amountCents === balance ? due : Math.min(amountCents, due);
      setBalance(due);
      setAmount(decimal(value));
      setReceived(value > 0 ? decimal(value) : "");
      if (due !== balance) setMessage(due ? `Saldo actualizado a ${money(decimal(due))}.` : "La cuenta ya está saldada.");
      if (value !== amountCents) key.current = crypto.randomUUID();
    } catch (error) { setMessage((error as Error).message); }
    finally { setChecking(false); }
  }

  if (!show) {
    return (
      <div className="payment-form">
        <Button variant="outline" onClick={() => setShow(true)}>Registrar cobro</Button>
      </div>
    );
  }

  return (
    <form
      className="payment-subform"
      aria-label="Registrar cobro"
      onChange={() => { key.current = crypto.randomUUID(); setMessage(""); }}
      onSubmit={e => {
        e.preventDefault();
        if (busy || checking || tooMuch || shortCash || amountCents <= 0) return;
        setMessage("");
        void run(async () => {
          try {
            await mutation(`orders/${orderId}/payments`, { amount, expectedDue: decimal(balance), method, reference }, "POST", { "Idempotency-Key": key.current });
          } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
              const due = await liveBalance().catch(() => balance);
              if (due !== balance) {
                setBalance(due);
                setAmount(decimal(Math.min(due, amountCents)));
                setMessage(due ? `El saldo cambió a ${money(decimal(due))}. Revisa el importe y confirma nuevamente.` : "La cuenta ya está saldada.");
                key.current = crypto.randomUUID();
              }
            }
            throw error;
          }
          if (!inline) setShow(false);
        }, `Cobro de ${money(amount)} registrado.`);
      }}
    >
      <fieldset className="choice-group">
        <legend>Medio de pago</legend>
        {paymentMethods.map(m => (
          <label key={m.value} className="choice">
            <input type="radio" name="method" value={m.value} checked={method === m.value} onChange={() => setMethod(m.value)} />
            {m.label}
          </label>
        ))}
      </fieldset>

      <div className="form-grid">
        <label>
          Importe a cobrar (S/)
          <input value={amount} onChange={e => setAmount(e.target.value)} type="number" inputMode="decimal" step="0.01" min="0.01" required />
        </label>
        {method === "EFECTIVO" ? (
          <label>
            Recibido en efectivo (S/)
            <input type="number" inputMode="decimal" step="0.01" min="0.01" value={received} onChange={e => setReceived(e.target.value)} placeholder="Para calcular el vuelto" />
          </label>
        ) : (
          <label>
            N.° de operación o voucher
            <input value={reference} onChange={e => setReference(e.target.value)} maxLength={100} required={needsReference} minLength={3} placeholder="Código de Yape, Plin, tarjeta…" />
          </label>
        )}
      </div>

      {method === "EFECTIVO" && (
        <div className="quick-cash-row" role="group" aria-label="Montos rápidos recibidos">
          <button type="button" className="quick-cash-btn" disabled={busy || checking} onClick={() => void exact()}>Exacto</button>
          {["20.00", "50.00", "100.00", "200.00"].map(v => (
            <button key={v} type="button" className="quick-cash-btn" onClick={() => setReceived(v)}>S/ {Number(v)}</button>
          ))}
        </div>
      )}
      {change !== null && (
        <p className={`payment-change-box ${change < 0 ? "is-short" : ""}`}>
          <span>{change < 0 ? "Falta por cubrir" : "Vuelto"}</span>
          <strong>{money(decimal(Math.abs(change)))}</strong>
        </p>
      )}
      {message && <p role="status" className="small-note">{message}</p>}
      {tooMuch && <p role="alert" className="field-error">El importe supera el saldo de {money(decimal(balance))}.</p>}

      <div className="order-actions">
        <Button className="button-primary" disabled={busy || checking || tooMuch || shortCash || !amountCents}>
          Confirmar pago de {money(decimal(amountCents))}
        </Button>
        {!inline && <Button type="button" variant="ghost" onClick={() => setShow(false)}>Cancelar</Button>}
      </div>
      <p className="small-note">Registra un pago ya recibido y verificado. Para pagar con dos medios, registra un pago por cada uno.</p>
    </form>
  );
}
