"use client";
import { Button } from "@restaurant/ui";
import { mutation, type Table, type User } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";

/** Cambiar o juntar mesa en una ventana flotante (antes era un acordeón). */
export function TableTransfer({ table, tables, user, run, busy }: { table: Table; tables: Table[]; user: User; run: (task: () => Promise<unknown>) => Promise<void>; busy: boolean }) {
  const attention = table.attentions[0];
  if (!attention || attention.status !== "OPEN") return null;
  return (
    <PanelButton label="Cambiar o juntar mesa" title={`Mover la mesa ${table.name}`} description="Trasladar requiere una mesa libre. Juntar suma los consumos a la mesa elegida y conserva el historial." modal className="capsule">
      {close => (
        <form
          onSubmit={e => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void run(async () => {
              await mutation(`accounts/${attention.id}/move`, { version: attention.version, targetTableId: data.get("target"), reason: data.get("reason"), merge: data.get("merge") === "on" });
              close();
            });
          }}
        >
          <label>
            Mesa de destino
            <select name="target" required defaultValue="">
              <option value="" disabled>Elige una mesa</option>
              {tables.filter(t => t.active && t.id !== table.id && !(user.role === "WAITER" && t.attentions[0] && t.attentions[0].waiterId !== user.id)).map(t => <option key={t.id} value={t.id}>{t.name} · {t.zone}{t.attentions.length ? " (en atención)" : " (libre)"}</option>)}
            </select>
          </label>
          <label><input type="checkbox" name="merge" /> Juntar consumos con la cuenta de destino</label>
          <label>Motivo<input name="reason" minLength={5} maxLength={300} required /></label>
          <div className="order-actions">
            <Button className="button-primary" disabled={busy}>Confirmar cambio de mesa</Button>
            <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
          </div>
        </form>
      )}
    </PanelButton>
  );
}
