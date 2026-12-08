"use client";
import { useId } from "react";
import { Button } from "@restaurant/ui";
import { SidePanel } from "./side-panel";

/**
 * Pide el motivo de una acción que queda auditada (rechazar o cancelar un pedido, anular un plato).
 * Reemplaza `prompt()`: valida el mínimo de 5 caracteres antes de enviar, se ve igual en celular y se cierra con Esc.
 */
export function ReasonDialog({ open, title, description, confirmLabel, busy = false, onSubmit, onClose }: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  busy?: boolean;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}) {
  const hint = useId();
  return (
    <SidePanel open={open} onClose={onClose} title={title} description={description} modal>
      <form onSubmit={e => {
        e.preventDefault();
        const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim();
        onClose();
        onSubmit(reason);
      }}>
        <label>Motivo<textarea name="reason" required minLength={5} maxLength={300} rows={3} aria-describedby={hint} autoFocus /></label>
        <p id={hint} className="small-note">Entre 5 y 300 caracteres. Queda registrado en la auditoría.</p>
        <div className="order-actions">
          <Button variant="danger" disabled={busy}>{confirmLabel}</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Volver</Button>
        </div>
      </form>
    </SidePanel>
  );
}
