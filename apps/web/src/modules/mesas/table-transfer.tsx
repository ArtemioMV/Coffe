"use client";
import { Button } from "@restaurant/ui";
import { mutation, type Run, type Table, type User } from "@/lib/client";
import { SidePanel } from "@/components/side-panel";

/** Cambiar o juntar mesa en una ventana flotante; se abre desde el menú «⋮» de la mesa. */
export function TransferPanel({ open, onClose, table, tables, user, run, busy }: { open: boolean; onClose: () => void; table: Table; tables: Table[]; user: User; run: Run; busy: boolean }) {
  const attention = table.attentions[0];
  if (!attention || attention.status !== "OPEN") return null;
  const targets = tables.filter(t => t.active && t.id !== table.id && !(user.role === "WAITER" && t.attentions[0] && t.attentions[0].waiterId !== user.id));
  return (
    <SidePanel open={open} onClose={onClose} title={`Mover la mesa ${table.name}`} description="Trasladar requiere una mesa libre. Juntar suma los consumos a la mesa elegida y conserva el historial." modal>
      <form
        onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const target = targets.find(t => t.id === data.get("target"));
          const merge = data.get("merge") === "on";
          void run(async () => {
            await mutation(`accounts/${attention.id}/move`, { version: attention.version, targetTableId: data.get("target"), reason: data.get("reason"), merge });
            onClose();
          }, merge ? `Consumos juntados con la mesa ${target?.name ?? ""}.` : `Atención trasladada a la mesa ${target?.name ?? ""}.`);
        }}
      >
        <label>
          Mesa de destino
          <select name="target" required defaultValue="">
            <option value="" disabled>Elige una mesa</option>
            {targets.map(t => <option key={t.id} value={t.id}>{t.name} · {t.zone}{t.attentions.length ? " (en atención)" : " (libre)"}</option>)}
          </select>
        </label>
        <label><input type="checkbox" name="merge" /> Juntar consumos con la cuenta de destino</label>
        <label>Motivo<input name="reason" minLength={5} maxLength={300} required /></label>
        <div className="order-actions">
          <Button className="button-primary" disabled={busy}>Confirmar cambio de mesa</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        </div>
      </form>
    </SidePanel>
  );
}
