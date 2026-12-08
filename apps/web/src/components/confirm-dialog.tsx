"use client";
import type { ReactNode } from "react";
import { Button } from "@restaurant/ui";
import { SidePanel } from "./side-panel";

/**
 * Confirmación antes de una acción que no se deshace fácil (renovar QR, desactivar…). Reemplaza `confirm()`,
 * que no sigue el estilo del panel y en algunos navegadores de celular se bloquea.
 * El botón de confirmar dice exactamente lo que hará; «Cancelar» es la salida segura.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, danger = false, busy = false, onConfirm, onClose }: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <SidePanel open={open} onClose={onClose} title={title} modal>
      <div className="confirm-body">{children}</div>
      <div className="order-actions">
        <Button variant={danger ? "danger" : "default"} disabled={busy} onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
      </div>
    </SidePanel>
  );
}
