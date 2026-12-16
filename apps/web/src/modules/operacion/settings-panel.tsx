"use client";
import type { RestaurantSettings } from "@restaurant/contracts";
import { RestaurantSettingsBlock } from "./restaurant-settings";
import { OperationForm } from "./form";
import type { Execute, Meta } from "./types";
import { DiagnosticsPanel } from "./diagnostics-panel";
import { PanelButton } from "@/components/side-panel";
import { Block } from "./block";
import { documentTypeLabel, documentTypes } from "@/modules/caja/labels";
import { Pagination, usePaged } from "@/components/pagination";

export function SettingsPanel({ config, execute, data, refresh = 0 }: { config: { version: number; data: RestaurantSettings }; execute: Execute; data: Meta; refresh?: number }) {
  const series = usePaged([...data.series].sort((a, b) => a.series.localeCompare(b.series, "es") || a.type.localeCompare(b.type, "es")), 10);
  return <><RestaurantSettingsBlock config={config} execute={execute} />
    <Block title="Series de comprobantes" note="Boleta empieza con B (B001), factura con F (F001); la nota de crédito usa la letra del comprobante que anula (BC01, FC01)." actions={
      <PanelButton label="Agregar serie" title="Nueva serie" modal>
        {close => <OperationForm onDone={close} title="Serie de documentos" submitLabel="Guardar serie" path="master/series" execute={execute} fields={[{ name: "type", label: "Tipo", required: true, options: Object.entries(documentTypes).map(([value, label]) => ({ value, label })) }, { name: "series", label: "Serie (ej. B001, F001, BC01)", required: true }]} />}
      </PanelButton>
    }>
      {series.total > 0 ? (<>
        <div className="table-scroll"><table>
          <caption className="sr-only">Series registradas</caption>
          <thead><tr><th>Comprobante</th><th>Serie</th><th className="numeric">Último número</th></tr></thead>
          <tbody>{series.pageItems.map(s => <tr key={s.id}><td>{documentTypeLabel(s.type)}</td><td><strong>{s.series}</strong></td><td className="numeric">{s.sequence}</td></tr>)}</tbody>
        </table></div>
        <Pagination {...series} onPage={series.setPage} label="series" />
      </>) : <p className="report-empty">Todavía no hay series. Sin una serie de boleta o ticket, caja no puede emitir comprobantes.</p>}
    </Block>
    {/* El alta del personal y su PIN viven solo en Usuarios, junto al rol y la desactivación. */}
    <DiagnosticsPanel execute={execute} refresh={refresh} />
  </>;
}
