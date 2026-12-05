"use client";
import { api } from "@/lib/client";

/** Datos públicos del local que se leen en el navegador (pie de página, botón de WhatsApp). */
export type PublicBusiness = { name: string; ruc: string; address: string; whatsapp?: string };

let pending: Promise<PublicBusiness> | null = null;

/** Una sola consulta a /business por carga de página, compartida por todos los componentes. */
export function loadBusiness() {
  pending ??= api<PublicBusiness>("business").catch(error => {
    pending = null;
    throw error;
  });
  return pending;
}
