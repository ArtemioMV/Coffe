"use client";
import { EntityList } from "@/components/entity-list";
import type { RestaurantSettings } from "@restaurant/contracts";
import { RestaurantSettingsBlock } from "./restaurant-settings";
import { OperationForm } from "./form";
import type { Execute, Meta } from "./types";
import { DiagnosticsPanel } from "./diagnostics-panel";
import { PanelButton } from "@/components/side-panel";
import { Block } from "./block";
import { documentTypeLabel, documentTypes } from "@/modules/caja/labels";
import { roleNames } from "@/lib/roles";

const staffRoles = ["SUPERVISOR", "WAITER", "KITCHEN", "CASHIER", "ADMIN"] as const;

export function SettingsPanel({ config, execute, data, refresh = 0 }: { config: { version: number; data: RestaurantSettings }; execute: Execute; data: Meta; refresh?: number }) {
  return <><RestaurantSettingsBlock config={config} execute={execute} />
    <Block title="Series de comprobantes" note="Boleta empieza con B (B001), factura con F (F001); la nota de crédito usa la letra del comprobante que anula (BC01, FC01)." actions={
      <PanelButton label="Agregar serie" title="Nueva serie" modal>
        {close => <OperationForm onDone={close} title="Serie de documentos" submitLabel="Guardar serie" path="master/series" execute={execute} fields={[{ name: "type", label: "Tipo", required: true, options: Object.entries(documentTypes).map(([value, label]) => ({ value, label })) }, { name: "series", label: "Serie (ej. B001, F001, BC01)", required: true }]} />}
      </PanelButton>
    }>
      {data.series.length ? (
        <div className="table-scroll"><table>
          <caption className="sr-only">Series registradas</caption>
          <thead><tr><th>Comprobante</th><th>Serie</th><th className="numeric">Último número</th></tr></thead>
          <tbody>{data.series.map(s => <tr key={s.id}><td>{documentTypeLabel(s.type)}</td><td><strong>{s.series}</strong></td><td className="numeric">{s.sequence}</td></tr>)}</tbody>
        </table></div>
      ) : <p className="report-empty">Todavía no hay series. Sin una serie de boleta o ticket, caja no puede emitir comprobantes.</p>}
    </Block>
    <Block title="Personal" note="Para cambiar el rol o desactivar a alguien, usa la sección Usuarios." actions={
      <PanelButton label="Dar de alta" title="Nueva cuenta del personal" modal>
        {close => <OperationForm onDone={close} title="Personal" submitLabel="Crear cuenta" path="staff" execute={execute} fields={[{ name: "name", label: "Nombre", required: true }, { name: "email", label: "Correo", type: "email", required: true }, { name: "password", label: "Contraseña inicial", type: "password", required: true }, { name: "role", label: "Rol", required: true, options: staffRoles.map(v => ({ value: v, label: roleNames[v] })) }]} />}
      </PanelButton>
    } />
    <section className="surface"><h3>PIN del personal</h3><EntityList items={data.users.filter(u => u.active && u.role !== "CUSTOMER")} getKey={u => u.id} getName={u => u.name} action="Cambiar PIN" entity="del personal" plural="personas" getLabel={u => <>{u.name} · {(roleNames as Record<string, string>)[u.role] ?? u.role}</>} render={(u, close) => <><OperationForm onDone={close} title="PIN" path={`staff/${u.id}/pin`} execute={execute} fields={[{ name: "pin", label: "PIN de 4 a 6 dígitos", type: "password", required: true }]} /></>} /></section>
    <DiagnosticsPanel execute={execute} refresh={refresh} />
  </>;
}
