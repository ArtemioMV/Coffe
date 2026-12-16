"use client";
import { useRef } from "react";
import { Button } from "@restaurant/ui";
import { Select } from "@/components/select";
import type { Execute } from "./types";
export type Field = { name: string; label: string; type?: "text" | "number" | "email" | "password" | "checkbox" | "time"; value?: string | number | boolean; required?: boolean; min?: string; max?: string; step?: string; options?: { value: string; label: string }[] };
/**
 * Formulario genérico de Gestión. Al guardar bien: si es un alta (sin `extra.id`) se vacía para cargar otro
 * registro, y `onDone` permite cerrar el panel que lo contiene. Si falla, conserva lo escrito y la misma clave
 * de idempotencia para reintentar sin duplicar.
 * Con `onDone` el formulario vive dentro de un panel lateral: sin tarjeta ni título propios (el panel ya los tiene;
 * antes quedaba un recuadro dentro de otro).
 */
export function OperationForm({ title, path, fields, execute, method = "POST", extra = {}, onDone, submitLabel }: { title: string; path: string; fields: Field[]; execute: Execute; method?: string; extra?: Record<string, unknown>; onDone?: () => void; submitLabel?: string }) {
  const key = useRef("");
  const inPanel = Boolean(onDone);
  return <form className={inPanel ? "operation-form" : "surface operation-form"} onChange={() => { key.current = ""; }} onSubmit={e => {
    e.preventDefault(); const element = e.currentTarget, form = new FormData(element);
    const data: Record<string, unknown> = { ...extra };
    fields.forEach(field => { const value = String(form.get(field.name) ?? ""); data[field.name] = field.type === "checkbox" ? value === "on" : field.type === "number" && field.step !== "0.001" && field.step !== "0.0001" && field.step !== "0.01" ? Number(value) : value; });
    key.current ||= crypto.randomUUID();
    void execute(path, data, method, key.current).then(ok => {
      if (!ok) return;
      key.current = "";
      if (!("id" in extra)) element.reset();
      onDone?.();
    });
  }}>
    {!inPanel && <h3>{title}</h3>}
    <div className="operation-fields">{fields.map(field => field.type === "checkbox" ? (
      <label key={field.name}><input name={field.name} type="checkbox" defaultChecked={Boolean(field.value)} />{field.label}</label>
    ) : (
      <label key={field.name}>{field.label}
        {field.options ? <Select name={field.name} defaultValue={String(field.value ?? "")} required={field.required} placeholder="Selecciona" options={field.options} /> :
          <input name={field.name} type={field.type ?? "text"} defaultValue={String(field.value ?? "")} min={field.min} max={field.max} step={field.step} required={field.required} />}
      </label>
    ))}</div>
    <Button className="button-primary">{submitLabel ?? `Guardar ${title.toLocaleLowerCase("es")}`}</Button>
  </form>;
}
