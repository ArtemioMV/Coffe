"use client";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { loadBusiness } from "@/lib/business-client";
import { brandName } from "@/lib/brand";

/** Mensajes listos: abren WhatsApp con el texto escrito; la persona puede editarlo antes de enviar. */
const messages = [
  { label: "Reservar una mesa", text: `Hola, ${brandName}. ¿Puedo reservar una mesa para ___ personas el ___ a las ___?` },
  { label: "Horario de atención", text: "Hola, ¿cuál es su horario de atención hoy?" },
  { label: "Cómo llegar", text: `Hola, ¿me pueden indicar cómo llegar a ${brandName}?` },
  { label: "Grupo o celebración", text: "Hola, quisiera consultar por un almuerzo para un grupo o una celebración." },
  { label: "Consulta sobre la carta", text: "Hola, tengo una consulta sobre un plato de la carta." }
];

const link = (number: string, text?: string) =>
  `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

/** Marca de WhatsApp (glifo oficial, sin fondo propio: el botón le da el verde). */
function WhatsAppGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M19.05 4.91A9.82 9.82 0 0 0 12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.91-7.01Zm-7.01 15.24h-.01a8.23 8.23 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.22 8.22 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.17.24-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.39 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.11-.22-.17-.47-.29Z" />
    </svg>
  );
}

/**
 * Botón flotante de WhatsApp con mensajes listos. Solo aparece si el local configuró su número
 * (panel → Configuración, o BUSINESS_WHATSAPP). No se muestra en el panel del personal ni en impresiones.
 */
export function WhatsAppFloat() {
  const pathname = usePathname();
  const [number, setNumber] = useState("");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const hidden = pathname.startsWith("/panel");

  useEffect(() => {
    if (hidden) return;
    let active = true;
    loadBusiness().then(data => { if (active) setNumber(data.whatsapp || ""); }).catch(() => {});
    return () => { active = false; };
  }, [hidden]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onClick = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  useEffect(() => setOpen(false), [pathname]);

  if (hidden || !number) return null;

  return (
    <div className="wa-float" ref={root}>
      {open && (
        <div id={panelId} className="wa-panel" role="dialog" aria-label="Escríbenos por WhatsApp">
          <p className="wa-panel-title">Escríbenos por WhatsApp</p>
          <p className="wa-panel-hint">Elige un mensaje; podrás cambiarlo antes de enviarlo.</p>
          <ul>
            {messages.map(message => (
              <li key={message.label}>
                <a href={link(number, message.text)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                  {message.label}
                </a>
              </li>
            ))}
            <li>
              <a className="wa-own" href={link(number)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
                Escribir mi propio mensaje
              </a>
            </li>
          </ul>
        </div>
      )}
      <button
        type="button"
        className="wa-button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? "Cerrar mensajes de WhatsApp" : "Escríbenos por WhatsApp"}
        onClick={() => setOpen(v => !v)}
      >
        <WhatsAppGlyph />
      </button>
    </div>
  );
}
