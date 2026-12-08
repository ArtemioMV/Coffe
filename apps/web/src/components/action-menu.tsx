"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { MoreVertical } from "lucide-react";

export type MenuAction = {
  label: string;
  onSelect: () => void;
  /** Acciones que borran, desactivan o invalidan algo: se muestran en rojo y separadas al final. */
  danger?: boolean;
  disabled?: boolean;
};

/**
 * Menú de acciones «⋮» (patrón «menu button» de WAI-ARIA):
 * - el botón lleva `aria-haspopup="menu"` y `aria-expanded`; Enter, Espacio o ↓ abren y enfocan la primera acción;
 * - dentro: ↑ ↓ Inicio Fin para moverse, Enter para elegir, Esc o Tab para cerrar (el foco vuelve al botón);
 * - se abre en la capa superior del navegador (popover), así que no lo recortan tablas con scroll ni paneles.
 * Las acciones `false`/`null` se omiten, para escribir `cond && { … }` sin filtrar a mano.
 */
export function ActionMenu({ label, actions }: { label: string; actions: (MenuAction | false | null | undefined)[] }) {
  const items = actions.filter((action): action is MenuAction => Boolean(action));
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const regular = items.filter(item => !item.danger), danger = items.filter(item => item.danger);

  useEffect(() => {
    const list = menu.current;
    if (!list) return;
    const onToggle = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (!isOpen) return;
      place();
      // Sin desplazar: el menú ya está junto al botón; un desplazamiento aquí sacaba el botón de la vista y lo cerraba.
      list.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
    };
    list.addEventListener("toggle", onToggle);
    return () => list.removeEventListener("toggle", onToggle);
  }, []);

  // Mientras está abierto acompaña al botón si la página o la tabla se desplazan. No se cierra por desplazarse:
  // con el desplazamiento suave, el botón puede estar entrando en pantalla justo al abrir y el menú se cerraba solo.
  // Se cierra al tocar fuera, con Esc o con Tab.
  useEffect(() => {
    if (!open) return;
    const follow = () => place();
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => { window.removeEventListener("scroll", follow, true); window.removeEventListener("resize", follow); };
  }, [open]);

  function place() {
    const list = menu.current, button = trigger.current;
    if (!list || !button) return;
    const anchor = button.getBoundingClientRect(), size = list.getBoundingClientRect();
    const below = anchor.bottom + 4 + size.height <= window.innerHeight - 8;
    list.style.top = `${Math.max(8, below ? anchor.bottom + 4 : anchor.top - 4 - size.height)}px`;
    list.style.left = `${Math.min(window.innerWidth - size.width - 8, Math.max(8, anchor.right - size.width))}px`;
  }
  function hide() {
    if (menu.current?.matches(":popover-open")) menu.current.hidePopover();
  }
  function choose(action: MenuAction) {
    hide();
    trigger.current?.focus();
    action.onSelect();
  }
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      buttons[(next + buttons.length) % buttons.length]?.focus({ preventScroll: true });
    } else if (event.key === "Tab") {
      hide();
    }
  }

  if (!items.length) return null;
  const entry = (action: MenuAction) => (
    <button key={action.label} type="button" role="menuitem" tabIndex={-1} disabled={action.disabled}
      className={`action-menu-item${action.danger ? " is-danger" : ""}`} onClick={() => choose(action)}>
      {action.label}
    </button>
  );
  return (
    <>
      <button ref={trigger} type="button" className="button button-ghost icon-button action-menu-trigger" popoverTarget={id}
        aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id}
        onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); menu.current?.showPopover(); } }}>
        <MoreVertical aria-hidden />
      </button>
      <div ref={menu} id={id} popover="auto" role="menu" aria-label={label} className="action-menu" onKeyDown={move}>
        {regular.map(entry)}
        {regular.length > 0 && danger.length > 0 && <hr role="separator" />}
        {danger.map(entry)}
      </div>
    </>
  );
}
