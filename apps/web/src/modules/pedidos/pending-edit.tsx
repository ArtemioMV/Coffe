"use client";
import { Button } from "@restaurant/ui";
import { mutation, type Order, type Run } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";

/** Corrección de un pedido QR antes de confirmarlo, en panel lateral (antes era un acordeón dentro de la tarjeta). */
export function PendingEdit({ order, busy, run }: { order: Order; busy: boolean; run: Run }) {
  return (
    <PanelButton label="Corregir antes de confirmar" title={`Corregir pedido de la mesa ${order.tableName}`} description="Cantidad 0 retira el plato. Para rechazar toda la solicitud usa «Rechazar».">
      {close => (
        <form
          onSubmit={e => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const items = order.items
              .map(item => ({ productId: item.productId, expectedPrice: item.basePrice ?? item.price, optionIds: item.modifiers?.map(o => o.id) ?? [], quantity: Number(data.get(`qty-${item.id}`)), notes: String(data.get(`notes-${item.id}`) || "") }))
              .filter(item => item.quantity > 0);
            void run(async () => { await mutation(`orders/${order.id}/edit`, { version: order.version, items, notes: String(data.get("notes") || "") }); close(); }, "Corrección del pedido guardada.");
          }}
        >
          {order.items.map(item => (
            <div key={item.id} className="edit-line">
              <p className="edit-line-name">{item.name}</p>
              <div className="form-grid">
                <label>Cantidad<input name={`qty-${item.id}`} type="number" min="0" max="30" defaultValue={item.quantity} required /></label>
                <label>Indicaciones<input name={`notes-${item.id}`} defaultValue={item.notes} maxLength={200} /></label>
              </div>
            </div>
          ))}
          <label>Observaciones del pedido<textarea name="notes" defaultValue={order.notes} maxLength={500} /></label>
          <div className="order-actions">
            <Button className="button-primary" disabled={busy}>Guardar corrección</Button>
            <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
          </div>
        </form>
      )}
    </PanelButton>
  );
}
