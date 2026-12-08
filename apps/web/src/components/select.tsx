"use client";
import type { ComponentProps } from "react";

export type SelectOption = { value: string; label: string; disabled?: boolean };

/**
 * Selector del panel. Es un <select> nativo (funciona con teclado, lector de pantalla, FormData y el selector
 * del celular) con el estilo de styles/controles.css; en Chrome/Edge recientes la lista desplegable también
 * lleva el diseño del panel. `placeholder` agrega una primera opción vacía («Selecciona…»).
 */
export function Select({ options, placeholder, className, ...props }: Omit<ComponentProps<"select">, "children"> & { options: SelectOption[]; placeholder?: string }) {
  return (
    <select className={["select", className].filter(Boolean).join(" ")} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
  );
}
