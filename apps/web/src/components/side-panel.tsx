"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@restaurant/ui";

type Variant = "default" | "outline" | "ghost" | "danger";

/**
 * Panel lateral (o ventana centrada con `modal`) sobre <dialog> nativo: atrapa el foco, se cierra con Esc,
 * con la X o tocando fuera, y no mueve la página de fondo. En celular el lateral sube desde abajo.
 * Reemplaza los acordeones que escondían formularios.
 */
export function SidePanel({ open, onClose, title, description, children, modal = false, wide = false }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Ventana centrada y compacta (confirmaciones, formularios cortos) en vez de panel lateral. */
  modal?: boolean;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`side-panel ${modal ? "is-modal" : "is-drawer"} ${wide ? "is-wide" : ""}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      {open && (
        <div className="side-panel-body">
          <header className="side-panel-head">
            <div>
              <h2 id={titleId}>{title}</h2>
              {description && <p id={descriptionId}>{description}</p>}
            </div>
            <button type="button" className="side-panel-close" onClick={onClose} aria-label="Cerrar">
              <X aria-hidden />
            </button>
          </header>
          <div className="side-panel-content">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/**
 * Botón + panel lateral en un solo componente. `children` puede ser una función que recibe `close`
 * para cerrar el panel al guardar.
 */
export function PanelButton({ label, title, description, children, variant = "outline", modal, wide, className }: {
  label: ReactNode;
  title: string;
  description?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
  variant?: Variant;
  modal?: boolean;
  wide?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button type="button" variant={variant === "default" ? undefined : variant} className={className} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {label}
      </Button>
      <SidePanel open={open} onClose={close} title={title} description={description} modal={modal} wide={wide}>
        {typeof children === "function" ? children(close) : children}
      </SidePanel>
    </>
  );
}
