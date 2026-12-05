"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { cents, decimal, money } from "@restaurant/contracts";
import { mutation } from "@/lib/client";

type Run = (task: () => Promise<unknown>) => Promise<void>;

export const paymentMethods = [
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "YAPE", label: "Yape" },
  { value: "PLIN", label: "Plin" },
  { value: "TARJETA", label: "Tarjeta" },
  { value: "TRANSFERENCIA", label: "Transferencia" }
] as const;
export const methodLabel = (value: string) => paymentMethods.find(m => m.value === value)?.label ?? value;

const valid = (value: string) => /^\d{1,6}(\.\d{1,2})?$/.test(value);

/**
 * Cobro de un pago ya verificado sobre la cuenta completa (el servidor lo reparte entre sus comandas).
 * Pagos mixtos: se registra un pago por medio; tras cada uno el importe sugerido pasa al nuevo saldo.
 * `inline`: siempre abierto (pantalla de caja). Sin `inline`, se despliega con un botón (tarjetas de pedidos).
 */
export function PaymentForm({ orderId, due, run, busy, inline = false, preset }: {
  orderId: string; due: number; run: Run; busy: boolean; inline?: boolean;
  /** Importe propuesto desde fuera (p. ej. una parte de la división en partes iguales). `nonce` fuerza re-aplicarlo. */
  preset?: { amount: string; nonce: number };
}) {
  const [show, setShow] = useState(inline);
  const [method, setMethod] = useState("EFECTIVO");
  const [amount, setAmount] = useState(due.toFixed(2));
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    setAmount(due.toFixed(2));
    setReceived("");
    setReference("");
    key.current = crypto.randomUUID();
  }, [orderId, due]);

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
  const tooMuch = amountCents > Math.round(due * 100);
  const shortCash = method === "EFECTIVO" && receivedCents !== null && receivedCents < amountCents;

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
      onChange={() => { key.current = crypto.randomUUID(); }}
      onSubmit={e => {
        e.preventDefault();
        if (busy || tooMuch || shortCash || amountCents <= 0) return;
        void run(async () => {
          await mutation(`orders/${orderId}/payments`, { amount, method, reference }, "POST", { "Idempotency-Key": key.current });
          if (!inline) setShow(false);
        });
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
          <button type="button" className="quick-cash-btn" onClick={() => setReceived(amount)}>Exacto</button>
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
      {tooMuch && <p role="alert" className="field-error">El importe supera el saldo de {money(due)}.</p>}

      <div className="order-actions">
        <Button className="button-primary" disabled={busy || tooMuch || shortCash || !amountCents}>
          Confirmar pago de {money(decimal(amountCents))}
        </Button>
        {!inline && <Button type="button" variant="ghost" onClick={() => setShow(false)}>Cancelar</Button>}
      </div>
      <p className="small-note">Registra un pago ya recibido y verificado. Para pagar con dos medios, registra un pago por cada uno.</p>
    </form>
  );
}
