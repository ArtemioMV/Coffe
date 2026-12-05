"use client";
import { EntityList } from "@/components/entity-list";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import type { RestaurantSettings } from "@restaurant/contracts";
import { OperationForm } from "./form";
import type { Execute, Meta } from "./types";
import { DiagnosticsPanel } from "./diagnostics-panel";

export function SettingsPanel({ config, execute, data, refresh = 0 }: { config: { version: number; data: RestaurantSettings }; execute: Execute; data: Meta; refresh?: number }) {
  const [values, setValues] = useState(config.data);
  const labels: Record<keyof RestaurantSettings, string> = { businessName: "Razón social o nombre", ruc: "RUC", address: "Dirección", whatsapp: "WhatsApp del local (con código de país; vacío oculta el botón)", validationSeconds: "Primer aviso QR (segundos)", escalationSeconds: "Escalar QR (segundos)", pickupSeconds: "Primer aviso de recogida (segundos)", pickupEscalationSeconds: "Escalar recogida (segundos)", autoReleaseMinutes: "Liberación automática (minutos; 0 desactiva)", allowNegativeStock: "Permitir stock negativo", autoValidateTrusted: "Autovalidar tras una comanda confirmada en la visita", taxRate: "Tasa IGV incluida en precios", servicePercent: "Recargo de servicio (%)", pointsPerSol: "Puntos por sol pagado", redemptionPoints: "Puntos por bloque de canje", redemptionCents: "Céntimos de descuento por bloque", claimHolidays: "Feriados para el plazo de reclamos (AAAA-MM-DD, separados por coma)" };
  return <><form className="surface" onSubmit={e => { e.preventDefault(); void execute("settings", { version: config.version, data: values }, "PUT"); }}><h2>Configuración del restaurante</h2><div className="operation-fields">{(Object.keys(labels) as (keyof RestaurantSettings)[]).map(key => <label key={key}>{labels[key]}
    <input type={typeof values[key] === "boolean" ? "checkbox" : typeof values[key] === "number" ? "number" : "text"} checked={typeof values[key] === "boolean" ? Boolean(values[key]) : undefined} value={typeof values[key] === "boolean" ? undefined : String(values[key])} onChange={e => setValues(old => ({ ...old, [key]: typeof old[key] === "boolean" ? e.target.checked : typeof old[key] === "number" ? Number(e.target.value) : e.target.value }))} />
  </label>)}</div><Button>Guardar configuración</Button></form>
    <OperationForm title="Serie de documentos" path="master/series" execute={execute} fields={[{ name: "type", label: "Tipo", required: true, options: [["TICKET", "Ticket interno"], ["BOLETA", "Boleta"], ["FACTURA", "Factura"], ["NOTA_CREDITO", "Nota de crédito"]].map(([value, label]) => ({ value, label })) }, { name: "series", label: "Serie (ej. B001, F001, BC01)", required: true }]} />
    <section className="surface"><h3>Series registradas</h3>{data.series.map(s => <p key={s.id}>{s.type} · {s.series} · Último número {s.sequence}</p>)}</section>
    <OperationForm title="Personal" path="staff" execute={execute} fields={[{ name: "name", label: "Nombre", required: true }, { name: "email", label: "Correo", type: "email", required: true }, { name: "password", label: "Contraseña inicial", type: "password", required: true }, { name: "role", label: "Rol", required: true, options: ["SUPERVISOR", "WAITER", "KITCHEN", "CASHIER", "ADMIN"].map(v => ({ value: v, label: ({ SUPERVISOR: "Supervisor", WAITER: "Mozo", KITCHEN: "Cocina", CASHIER: "Caja", ADMIN: "Administrador" } as Record<string, string>)[v] })) }]} />
    <section className="surface"><h3>PIN del personal</h3><EntityList items={data.users.filter(u => u.active && u.role !== "CUSTOMER")} getKey={u => u.id} action="Cambiar PIN" entity="del personal" plural="personas" getLabel={u => <>{u.name} · {({ ADMIN: "Administración", SUPERVISOR: "Supervisión", WAITER: "Mozo", KITCHEN: "Cocina", CASHIER: "Caja" } as Record<string, string>)[u.role] ?? u.role}</>} render={u => <><OperationForm title="PIN" path={`staff/${u.id}/pin`} execute={execute} fields={[{ name: "pin", label: "PIN de 4 a 6 dígitos", type: "password", required: true }]} /></>} /></section>
    <DiagnosticsPanel execute={execute} refresh={refresh} />
  </>;
}
