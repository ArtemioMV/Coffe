"use client";
import { useRef } from "react";
import { Button } from "@restaurant/ui";
import type { Execute } from "./types";
export type Field = { name: string; label: string; type?: "text" | "number" | "email" | "password" | "checkbox" | "time"; value?: string | number | boolean; required?: boolean; min?: string; max?: string; step?: string; options?: { value: string; label: string }[] };
export function OperationForm({ title, path, fields, execute, method = "POST", extra = {} }: { title: string; path: string; fields: Field[]; execute: Execute; method?: string; extra?: Record<string, unknown> }) {
  const key = useRef("");
  return <form className="surface operation-form" onChange={() => { key.current = ""; }} onSubmit={e => {
    e.preventDefault(); const form = new FormData(e.currentTarget);
    const data: Record<string, unknown> = { ...extra };
    fields.forEach(field => { const value = String(form.get(field.name) ?? ""); data[field.name] = field.type === "checkbox" ? value === "on" : field.type === "number" && field.step !== "0.001" && field.step !== "0.0001" && field.step !== "0.01" ? Number(value) : value; });
    key.current ||= crypto.randomUUID();
    void execute(path, data, method, key.current).then(() => { key.current = ""; });
  }}>
    <h3>{title}</h3>
    <div className="operation-fields">{fields.map(field => <label key={field.name}>{field.label}
      {field.options ? <select name={field.name} defaultValue={String(field.value ?? "")} required={field.required}><option value="">Selecciona</option>{field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select> :
        <input name={field.name} type={field.type ?? "text"} defaultValue={field.type === "checkbox" ? undefined : String(field.value ?? "")} defaultChecked={field.type === "checkbox" ? Boolean(field.value) : undefined} min={field.min} max={field.max} step={field.step} required={field.required} />}
    </label>)}</div>
    <Button>Guardar {title.toLocaleLowerCase("es")}</Button>
  </form>;
}
