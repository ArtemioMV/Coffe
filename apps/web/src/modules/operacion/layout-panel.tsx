"use client";
import { EntityList } from "@/components/entity-list";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@restaurant/ui";
import { api, type Table } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { Select } from "@/components/select";
import { OperationForm } from "./form";
import { Block } from "./block";
import type { Execute, Meta } from "./types";
type Position = Table & { x: number; y: number; version: number; zoneId: string | null; type: string };
export function LayoutPanel({ data, execute }: { data: Meta; execute: Execute }) {
  const [tables, setTables] = useState<Position[]>([]), [selected, setSelected] = useState("");
  const [zone, setZone] = useState("");
  const original = useRef<Position[]>([]), dragging = useRef<string | null>(null);
  useEffect(() => { void api<{ tables: Position[] }>("tables").then(r => { setTables(r.tables.map((t, i) => !t.x && !t.y ? { ...t, x: (i % 8) * 125 + 10, y: Math.floor(i / 8) * 85 + 10 } : t)); original.current = r.tables; }); }, [data]);
  const change = (id: string, values: Partial<Position>) => setTables(old => old.map(t => t.id === id ? { ...t, ...values } : t));
  const table = tables.find(t => t.id === selected);
  const people = data.users.filter(u => u.active && ["WAITER", "SUPERVISOR"].includes(u.role));
  const nameOf = (id: string) => data.users.find(u => u.id === id)?.name ?? "—";
  return <>
    <Block title="Zonas" actions={<>
      <PanelButton label="Agregar zona" title="Nueva zona" modal>
        {close => <OperationForm onDone={close} title="Zona" submitLabel="Guardar zona" path="master/zone" execute={execute} fields={[{ name: "name", label: "Nombre (ej. Terraza, Jardín)", required: true }, { name: "position", label: "Orden", type: "number", min: "0", value: data.zones.length }]} />}
      </PanelButton>
      {data.zones.length > 0 && <PanelButton label="Asignar personal" title="Asignar personal a una zona" description="El mozo asignado recibe los avisos de las mesas de esa zona." modal>
        {close => people.length
          ? <OperationForm onDone={close} title="Asignación de zona" submitLabel="Guardar asignación" path="master/assignment" execute={execute} fields={[{ name: "zoneId", label: "Zona", required: true, options: data.zones.map(z => ({ value: z.id, label: z.name })) }, { name: "userId", label: "Mozo o supervisor", required: true, options: people.map(u => ({ value: u.id, label: u.name })) }, { name: "active", label: "Asignación activa", type: "checkbox", value: true }]} />
          : <p className="info-banner">No hay mozos ni supervisores activos. Dalos de alta en Usuarios.</p>}
      </PanelButton>}
    </>}>
      <EntityList items={data.zones} getKey={z => z.id} getName={z => z.name} entity="zona" empty="Todavía no hay zonas. Agrega una para ordenar el salón y asignar mozos."
        getLabel={z => <>{z.name}{!z.active && <small> · Inactiva</small>}<small> · {z.assignments.length ? z.assignments.map(a => nameOf(a.userId)).join(", ") : "sin personal asignado"}</small></>}
        render={(z, close) => <OperationForm onDone={close} title="Zona" path="master/zone" execute={execute} extra={{ id: z.id, version: z.version }} fields={[{ name: "name", label: "Nombre", value: z.name, required: true }, { name: "position", label: "Orden", type: "number", value: z.position }, { name: "active", label: "Activa", type: "checkbox", value: z.active }]} />} />
    </Block>
    <Block title="Estaciones de preparación" note="Cada plato se envía a una estación (cocina, barra…) y aparece en su pantalla." actions={
      <PanelButton label="Agregar estación" title="Nueva estación" modal>
        {close => <OperationForm onDone={close} title="Estación" submitLabel="Guardar estación" path="master/station" execute={execute} fields={[{ name: "code", label: "Código permanente en mayúsculas (ej. PARRILLA)", required: true }, { name: "name", label: "Nombre visible", required: true }]} />}
      </PanelButton>
    }>
      <EntityList items={data.stations} getKey={s => s.id} getName={s => s.name} entity="estación" plural="estaciones" empty="Todavía no hay estaciones."
        getLabel={s => <>{s.name}<small> · {s.code}</small>{!s.active && <small> · Inactiva</small>}</>}
        render={(s, close) => <OperationForm onDone={close} title="Estación" path="master/station" execute={execute} extra={{ id: s.id, version: s.version, code: s.code }} fields={[{ name: "name", label: "Nombre", value: s.name, required: true }, { name: "active", label: "Activa", type: "checkbox", value: s.active }]} />} />
    </Block>
    <section className="surface">
      <div className="table-head">
        <h2>Plano de mesas</h2>
        {data.zones.length > 1 && <div className="table-filters"><Select aria-label="Zona visible" value={zone} onChange={e => setZone(e.target.value)} options={[{ value: "", label: "Todas las zonas" }, ...data.zones.map(z => ({ value: z.id, label: z.name }))]} /></div>}
      </div>
      <p className="small-note">Arrastra una mesa o selecciónala y usa las flechas del teclado. También puedes introducir sus coordenadas. La zona de cada mesa se cambia en Mesas → «⋮» → Editar datos de la mesa.</p>
      <svg className="table-layout" viewBox="0 0 1100 700" aria-label="Editor de plano" onPointerMove={e => {
        if (!dragging.current) return;
        const rect = e.currentTarget.getBoundingClientRect();
        change(dragging.current, { x: Math.max(0, Math.min(1000, Math.round((e.clientX - rect.left) * 1100 / rect.width - 45))), y: Math.max(0, Math.min(600, Math.round((e.clientY - rect.top) * 700 / rect.height - 30))) });
      }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
        {tables.filter(t => !zone || t.zoneId === zone).map((t, index) => <g key={t.id} className={selected === t.id ? "layout-table selected" : "layout-table"} transform={`translate(${t.x},${t.y})`} role="button" tabIndex={0} aria-label={`Mesa ${t.name}`} onClick={() => setSelected(t.id)} onPointerDown={e => { setSelected(t.id); dragging.current = t.id; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }} onKeyDown={e => { const movement: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; if (movement[e.key]) { e.preventDefault(); change(t.id, { x: Math.max(0, Math.min(1000, t.x + movement[e.key][0])), y: Math.max(0, Math.min(600, t.y + movement[e.key][1])) }); } }}><rect width="100" height="60" rx="6" /><text x="50" y="35" textAnchor="middle">{t.name}</text></g>)}
      </svg>
      {table && <div className="operation-fields"><label>Mesa seleccionada<input value={table.name} readOnly /></label><label>Posición X<input type="number" min="0" max="1000" value={table.x} onChange={e => change(table.id, { x: Number(e.target.value) })} /></label><label>Posición Y<input type="number" min="0" max="600" value={table.y} onChange={e => change(table.id, { y: Number(e.target.value) })} /></label><label>Zona<input value={table.zone} readOnly /></label><label>Tipo<select value={table.type} onChange={e => change(table.id, { type: e.target.value })}><option value="SALON">Salón</option><option value="PARA_LLEVAR">Para llevar</option><option value="DELIVERY">Delivery</option></select></label></div>}
      <div className="order-actions"><Button onClick={() => void execute("layout", tables.filter(t => { const old = original.current.find(o => o.id === t.id); return old && (old.x !== t.x || old.y !== t.y || old.type !== t.type); }).map(t => ({ id: t.id, version: t.version, x: t.x, y: t.y, type: t.type })), "PUT")}>Guardar plano</Button><Button asChild variant="outline"><Link href="/panel/mesas/qr-lote">Imprimir QR por lote</Link></Button></div>
    </section>
  </>;
}
