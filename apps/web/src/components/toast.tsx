"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Avisos breves de resultado («Categoría creada», «No se pudo guardar…»).
 *
 * - `toast("…")` desde cualquier parte del panel; `<Toaster />` va una sola vez en el panel.
 * - Se muestran en la capa superior del navegador (popover), así que también se ven por encima de un panel
 *   lateral o una ventana abierta: antes, el error de un formulario dentro de una ventana quedaba oculto detrás.
 * - Éxito: se cierra solo a los 4 s. Error: 9 s y con botón para cerrarlo. Máximo 3 a la vez.
 * - Lectores de pantalla: región viva aparte (siempre presente), cortés para éxito y asertiva para error.
 * - Se monta en `<body>` (portal): es una capa global, no contenido del módulo; así `<main>` no lleva una
 *   región de alerta vacía permanente.
 */
/** `notice`: aviso que llega en vivo (pedido listo, cuenta pedida…), con detalle opcional. */
export type ToastTone = "success" | "error" | "notice";
type Item = { id: number; tone: ToastTone; text: string; detail?: string };
const DURATION: Record<ToastTone, number> = { success: 4000, notice: 6000, error: 9000 };

let items: Item[] = [];
let sequence = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const NONE: Item[] = [];
const never = () => () => {};

export function dismissToast(id: number) {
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
  const latest = list.at(-1);

  useEffect(() => {
    const element = layer.current;
    if (!element || typeof element.showPopover !== "function") return;
    // Se vuelve a abrir en cada aviso nuevo para quedar encima de un panel que se haya abierto después.
    if (element.matches(":popover-open")) element.hidePopover();
    if (list.length) element.showPopover();
  }, [list, client]);

  if (!client) return null;
  return createPortal(
    <>
      <div ref={layer} popover="manual" className="toaster" aria-label="Avisos">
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
    document.body
  );
}
