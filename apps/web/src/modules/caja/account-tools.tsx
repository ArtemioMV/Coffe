"use client";
import { useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { cents, money } from "@restaurant/contracts";
import { mutation, type Order, type Run, type User } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { paymentMethods } from "./labels";

/**
 * Herramientas de la cuenta: descuento autorizado (ventana flotante) y división por platos (panel lateral).
 * Antes eran acordeones dentro de la tarjeta.
 */
export function AccountTools({ group, user, run, busy }: { group: Order[]; user: User; run: Run; busy: boolean }) {
  const first = group[0];
  const items = group.filter(o => !["AWAITING_WAITER", "CANCELLED", "REJECTED"].includes(o.status)).flatMap(o => o.items).filter(i => !["CANCELLED", "REJECTED"].includes(i.status));
  const [splits, setSplits] = useState<{ name: string; amount: string; itemIds: string[] }[]>([]);
  const [people, setPeople] = useState(2);
  const key = useRef<Record<string, string>>({});
  if (!first.attentionId || !["ADMIN", "SUPERVISOR", "CASHIER"].includes(user.role)) return null;
  const paid = group.some(o => cents(o.paid) > 0);
  const canDiscount = ["ADMIN", "SUPERVISOR"].includes(user.role) && !paid && first.accountStatus !== "CLOSED";
  const canSplit = ["ADMIN", "CASHIER"].includes(user.role) && (!paid || splits.length > 0) && items.length > 0;
  if (!canDiscount && !canSplit) return null;

  return (
    <div className="order-actions account-tools">
      {canDiscount && (
        <PanelButton label="Descuento" title="Descuento autorizado" description="Queda registrado con tu usuario y el motivo." modal>
          {close => (
            <form
              onSubmit={e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void run(async () => {
                  await mutation(`operations/accounts/${first.attentionId}/discount`, { version: first.accountVersion, amount: String(f.get("amount")), reason: String(f.get("reason")) });
                  close();
                }, "Descuento autorizado.");
              }}
            >
              <label>Descuento (S/)<input name="amount" type="number" min="0" step="0.01" defaultValue={first.accountDiscount ?? "0.00"} required /></label>
              <label>Motivo<input name="reason" minLength={5} maxLength={300} required /></label>
              <div className="order-actions">
                <Button className="button-primary" disabled={busy}>Autorizar descuento</Button>
                <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              </div>
            </form>
          )}
        </PanelButton>
      )}

      {canSplit && (
        <PanelButton label="Dividir por platos" title="Dividir cuenta por platos" description="Asigna cada plato a una persona; el sistema calcula cuánto paga cada una." wide>
          <label className="split-people">
            Personas
            <input type="number" min="2" max="10" value={people} onChange={e => setPeople(Math.min(10, Math.max(2, Number(e.target.value))))} />
          </label>
          <form
            onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const groups = Array.from({ length: people }, (_, index) => ({ name: `Persona ${index + 1}`, itemIds: items.filter(item => Number(f.get(item.id)) === index).map(i => i.id) })).filter(g => g.itemIds.length);
              // Solo calcula: las partes aparecen debajo, no hace falta aviso.
              void run(async () => { setSplits((await mutation<{ groups: typeof splits }>(`operations/accounts/${first.attentionId}/split`, { groups })).groups); }, false);
            }}
          >
            <div className="split-items">
              {items.map(item => (
                <label key={item.id}>
                  {item.quantity} × {item.name}
                  <select name={item.id}>
                    {Array.from({ length: people }, (_, index) => <option key={index} value={index}>Persona {index + 1}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <Button disabled={busy}>Calcular partes</Button>
          </form>

          {splits.map(part => (
            <form
              key={part.name}
              className="split-payment"
              onChange={() => { delete key.current[part.name]; }}
              onSubmit={e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                key.current[part.name] ||= crypto.randomUUID();
                void run(async () => {
                  await mutation(`orders/${first.id}/payments`, { amount: part.amount, itemIds: part.itemIds, method: f.get("method"), reference: f.get("reference") || "" }, "POST", { "Idempotency-Key": key.current[part.name] });
                  delete key.current[part.name];
                  setSplits(old => old.filter(p => p.name !== part.name));
                }, `Pago de ${part.name.toLocaleLowerCase("es")} registrado.`);
              }}
            >
              <h3>{part.name} · {money(part.amount)}</h3>
              <div className="form-grid">
                <label>Medio de pago<select name="method">{paymentMethods.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
                <label>N.° de operación (si no es efectivo)<input name="reference" maxLength={100} /></label>
              </div>
              <Button className="button-primary" disabled={busy}>Cobrar {part.name.toLowerCase()}</Button>
            </form>
          ))}
          {!!splits.length && paid && <p className="small-note">Las partes restantes siguen disponibles; también puedes registrar un pago por monto.</p>}
        </PanelButton>
      )}
    </div>
  );
}
