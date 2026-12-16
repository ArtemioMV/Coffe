"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Avisos breves de resultado («Categoría creada», «No se pudo guardar…»).
 *
 * - `toast("…")` desde cualquier pantalla; `<Toaster />` vive en el layout raíz.
 * - Usa la capa superior del navegador cuando está disponible. Dentro de una ventana modal, el
 *   aviso se monta en el diálogo para que siga visible y accesible incluso sin Popover API.
 * - Éxito: se cierra solo a los 6 s. Error: 9 s. Máximo 3 a la vez.
 * - Lectores de pantalla: región viva aparte (siempre presente), cortés para éxito y asertiva para error.
 */
/** `notice`: aviso que llega en vivo (pedido listo, cuenta pedida…), con detalle opcional. */
export type ToastTone = "success" | "error" | "notice";
type Item = { id: number; tone: ToastTone; text: string; detail?: string };
const DURATION: Record<ToastTone, number> = { success: 6000, notice: 6000, error: 9000 };

let items: Item[] = [];
let sequence = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const NONE: Item[] = [];
const never = () => () => {};

export function dismissToast(id: number) {
  if (!items.some(item => item.id === id)) return;
  items = items.filter(item => item.id !== id);
  emit();
}

export function dismissAllToasts() {
  if (!items.length) return;
  items = [];
  emit();
}

export function toast(text: string, tone: ToastTone = "success", detail?: string) {
  // El mismo texto dos veces seguidas (doble clic, evento repetido) no se apila: se renueva el que ya está.
  items = items.filter(item => !(item.text === text && item.tone === tone && item.detail === detail));
  const id = ++sequence;
  items = [...items.slice(-2), { id, tone, text, detail }];
  emit();
  setTimeout(() => dismissToast(id), DURATION[tone]);
  return id;
}

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => NONE);
  // En el servidor no hay `document`: el portal se monta solo en el navegador.
  const client = useSyncExternalStore(never, () => true, () => false);
  const layer = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  const active = list.length > 0;
  const popover = client && typeof HTMLElement.prototype.showPopover === "function";
  const latest = list.find(item => item.id === sequence);

  useEffect(() => {
    if (!client || !active) {
      setHost(null);
      return;
    }
    const updateHost = () => {
      const root = document.fullscreenElement ?? document.body;
      const dialogs = root.querySelectorAll("dialog[open]");
      const focusedDialog = document.activeElement?.closest("dialog[open]");
      setHost(focusedDialog && root.contains(focusedDialog) ? focusedDialog : dialogs.item(dialogs.length - 1) ?? root);
    };
    updateHost();
    const observer = new MutationObserver(updateHost);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("fullscreenchange", updateHost);
    return () => {
      observer.disconnect();
      document.removeEventListener("fullscreenchange", updateHost);
    };
  }, [active, client]);

  useEffect(() => {
    const element = layer.current;
    if (!popover || !element) return;
    if (active && !element.matches(":popover-open")) element.showPopover();
    if (!active && element.matches(":popover-open")) element.hidePopover();
  }, [active, host, popover]);

  if (!client) return null;
  return createPortal(
    <>
      <div ref={layer} popover={popover ? "manual" : undefined} className="toaster" aria-label="Avisos" hidden={!active}>
        {list.map(item => (
          <div key={item.id} className={`toast toast-${item.tone}`}>
            <p>{item.text}{item.detail && <small>{item.detail}</small>}</p>
            <button type="button" className="toast-close" aria-label="Cerrar aviso" onClick={() => dismissToast(item.id)}>
              <X size={15} aria-hidden />
            </button>
          </div>
        ))}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{latest && latest.tone !== "error" ? [latest.text, latest.detail].filter(Boolean).join(". ") : ""}</p>
      <p className="sr-only" role="alert">{latest?.tone === "error" ? latest.text : ""}</p>
    </>,
    host ?? document.body
  );
}
