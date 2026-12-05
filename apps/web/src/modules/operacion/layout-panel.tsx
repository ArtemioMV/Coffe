"use client";
import { EntityList } from "@/components/entity-list";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@restaurant/ui";
import { api, type Table } from "@/lib/client";
import { OperationForm } from "./form";
import type { Execute, Meta } from "./types";
type Position = Table & { x: number; y: number; version: number; zoneId: string | null; type: string };
export function LayoutPanel({ data, execute }: { data: Meta; execute: Execute }) {
  const [tables, setTables] = useState<Position[]>([]), [selected, setSelected] = useState("");
  const [zone, setZone] = useState("");
  const original = useRef<Position[]>([]), dragging = useRef<string | null>(null);
  useEffect(() => { void api<{ tables: Position[] }>("tables").then(r => { setTables(r.tables.map((t, i) => !t.x && !t.y ? { ...t, x: (i % 8) * 125 + 10, y: Math.floor(i / 8) * 85 + 10 } : t)); original.current = r.tables; }); }, [data]);
  const change = (id: string, values: Partial<Position>) => setTables(old => old.map(t => t.id === id ? { ...t, ...values } : t));
  const table = tables.find(t => t.id === selected);
  return <>
    <OperationForm title="Zona" path="master/zone" execute={execute} fields={[{ name: "name", label: "Nombre", required: true }, { name: "position", label: "Orden", type: "number", min: "0", value: 0 }]} />
    <OperationForm title="Estación" path="master/station" execute={execute} fields={[{ name: "code", label: "Código permanente (mayúsculas)", required: true }, { name: "name", label: "Nombre", required: true }]} />
    <OperationForm title="Asignación de zona" path="master/assignment" execute={execute} fields={[{ name: "zoneId", label: "Zona", required: true, options: data.zones.map(z => ({ value: z.id, label: z.name })) }, { name: "userId", label: "Mozo o supervisor", required: true, options: data.users.filter(u => u.active && ["WAITER", "SUPERVISOR"].includes(u.role)).map(u => ({ value: u.id, label: u.name })) }, { name: "active", label: "Asignación activa", type: "checkbox", value: true }]} />
    <section className="surface"><h2>Plano de mesas</h2><p>Arrastra una mesa o selecciónala y usa las flechas del teclado. También puedes introducir sus coordenadas.</p>
      <label>Zona visible<select value={zone} onChange={e => setZone(e.target.value)}><option value="">Todas</option>{data.zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
      <svg className="table-layout" viewBox="0 0 1100 700" aria-label="Editor de plano" onPointerMove={e => {
        if (!dragging.current) return;
        const rect = e.currentTarget.getBoundingClientRect();
        change(dragging.current, { x: Math.max(0, Math.min(1000, Math.round((e.clientX - rect.left) * 1100 / rect.width - 45))), y: Math.max(0, Math.min(600, Math.round((e.clientY - rect.top) * 700 / rect.height - 30))) });
      }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
        {tables.filter(t => !zone || t.zoneId === zone).map((t, index) => <g key={t.id} className={selected === t.id ? "layout-table selected" : "layout-table"} transform={`translate(${t.x},${t.y})`} role="button" tabIndex={0} aria-label={`Mesa ${t.name}`} onClick={() => setSelected(t.id)} onPointerDown={e => { setSelected(t.id); dragging.current = t.id; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }} onKeyDown={e => { const movement: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; if (movement[e.key]) { e.preventDefault(); change(t.id, { x: Math.max(0, Math.min(1000, t.x + movement[e.key][0])), y: Math.max(0, Math.min(600, t.y + movement[e.key][1])) }); } }}><rect width="100" height="60" rx="6" /><text x="50" y="35" textAnchor="middle">{t.name}</text></g>)}
      </svg>
      {table && <div className="operation-fields"><label>Mesa seleccionada<input value={table.name} readOnly /></label><label>Posición X<input type="number" min="0" max="1000" value={table.x} onChange={e => change(table.id, { x: Number(e.target.value) })} /></label><label>Posición Y<input type="number" min="0" max="600" value={table.y} onChange={e => change(table.id, { y: Number(e.target.value) })} /></label><label>Zona<select value={table.zoneId ?? ""} onChange={e => change(table.id, { zoneId: e.target.value || null })}><option value="">Sin zona configurada</option>{data.zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label><label>Tipo<select value={table.type} onChange={e => change(table.id, { type: e.target.value })}><option value="SALON">Salón</option><option value="PARA_LLEVAR">Para llevar</option><option value="DELIVERY">Delivery</option></select></label></div>}
      <div className="order-actions"><Button onClick={() => void execute("layout", tables.filter(t => { const old = original.current.find(o => o.id === t.id); return old && (old.x !== t.x || old.y !== t.y || old.zoneId !== t.zoneId || old.type !== t.type); }).map(t => ({ id: t.id, version: t.version, x: t.x, y: t.y, zoneId: t.zoneId, type: t.type })), "PUT")}>Guardar plano</Button><Button asChild variant="outline"><Link href="/panel/mesas/qr-lote">Imprimir QR por lote</Link></Button></div>
    </section>
    <section className="surface"><h3>Zonas y estaciones registradas</h3><EntityList items={data.zones} getKey={z => z.id} entity="zona" getLabel={z => <>{z.name}</>} render={z => <><OperationForm title="Zona" path="master/zone" execute={execute} extra={{ id: z.id, version: z.version }} fields={[{ name: "name", label: "Nombre", value: z.name, required: true }, { name: "position", label: "Orden", type: "number", value: z.position }, { name: "active", label: "Activa", type: "checkbox", value: z.active }]} /></>} /><EntityList items={data.stations} getKey={s => s.id} entity="estación" plural="estaciones" getLabel={s => <>{s.name}</>} render={s => <><OperationForm title="Estación" path="master/station" execute={execute} extra={{ id: s.id, version: s.version, code: s.code }} fields={[{ name: "name", label: "Nombre", value: s.name, required: true }, { name: "active", label: "Activa", type: "checkbox", value: s.active }]} /></>} /></section>
  </>;
}
