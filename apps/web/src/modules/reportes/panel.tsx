"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { methodLabel } from "@/modules/caja/labels";
import { Pagination, usePaged } from "@/components/pagination";

type Report = {
  collected: string;
  orderCount: number;
  timingsSeconds: Record<string, number | null>;
  rows: { dimension: string; name: string; count: number; revenue: string; cost: string; margin: string; foodCostPercent: number | null }[];
  replenishment: { id: string; name: string; unit: string; stock: string; suggested: string; consumed: string; counted: boolean; variance: string; waste: string }[];
  alerts: { id: string; kind: string }[];
  shifts: { id: string; opening: string; openedAt: string; closedAt: string | null; difference: Record<string, string> | null }[];
};

const dimensions = ["producto", "categoría", "estación", "día", "hora", "mozo", "medio de pago", "cancelaciones", "reembolsos"];
/** Nombres de las alertas de conciliación (también los usa Diagnóstico en Gestión). */
export const alertLabels: Record<string, string> = { ORDER_TOTAL_MISMATCH: "Diferencia en total de pedido", OUTBOX_STALLED: "Envío pendiente en cola", NEGATIVE_STOCK: "Stock negativo detectado" };
const timingLabels: Record<string, string> = { validation: "Validación del mozo", preparation: "Preparación", service: "Servicio", collection: "Cobro" };
const limaDate = (iso: string) => new Date(iso).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" });

/** Ventas por día/hora/producto/…, costos y márgenes, tiempos, reposición, arqueos y alertas (ARQUITECTURA §13.6). */
export function AdvancedReports({ refresh = 0 }: { refresh?: number }) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [dimension, setDimension] = useState("producto");
  const [result, setResult] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const query = `from=${from}&to=${to}`;

  useEffect(() => {
    let active = true;
    void api<Report>(`operations/reports?${query}`)
      .then(r => { if (active) { setResult(r); setError(""); } })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [query, refresh]);

  const rows = result?.rows.filter(r => r.dimension === dimension) ?? [];
  // Productos, insumos, turnos y alertas crecen con el negocio: cada tabla va paginada.
  const pagedRows = usePaged(rows, 15);
  const pagedStock = usePaged(result?.replenishment ?? [], 15);
  const pagedShifts = usePaged(result?.shifts ?? [], 10);
  const pagedAlerts = usePaged(result?.alerts ?? [], 10);

  return (
    <section className="surface report-panel" aria-labelledby="reportes-ventas">
      <h2 id="reportes-ventas">Ventas, costos y tiempos</h2>
      <div className="operation-fields">
        <label>Desde<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>
          Agrupar por
          <select value={dimension} onChange={e => setDimension(e.target.value)}>
            {dimensions.map(d => <option key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</option>)}
          </select>
        </label>
      </div>

      {error && <p role="alert" className="error-banner">{error}</p>}
      {!result && !error && <p className="small-note" role="status">Cargando reportes…</p>}

      {result && (
        <>
          <dl className="report-figures">
            <div><dt>Cobrado en el periodo</dt><dd>{money(result.collected)}</dd></div>
            <div><dt>Pedidos creados</dt><dd>{result.orderCount}</dd></div>
            {Object.entries(result.timingsSeconds).map(([key, value]) => (
              <div key={key}><dt>{timingLabels[key] ?? key}</dt><dd>{value === null ? "Sin datos" : `${Math.round(value / 60)} min`}</dd></div>
            ))}
          </dl>

          <div className="report-block">
            <div className="report-block-head">
              <h3>Por {dimension}</h3>
              <Button asChild variant="outline"><a href={`/api/v1/operations/reports.csv?${query}`} download>Descargar CSV para Excel</a></Button>
            </div>
            {rows.length ? (
              <div className="report-scroll">
                <table>
                  <thead><tr><th>Nombre</th><th className="numeric">Cantidad</th><th className="numeric">Venta antes de descuentos</th><th className="numeric">Costo</th><th className="numeric">Margen</th><th className="numeric">Costo %</th></tr></thead>
                  <tbody>
                    {pagedRows.pageItems.map(r => (
                      <tr key={r.name}>
                        <td>{dimension === "medio de pago" ? methodLabel(r.name) : r.name}</td>
                        <td className="numeric">{r.count}</td>
                        <td className="numeric">{money(r.revenue)}</td>
                        <td className="numeric">{money(r.cost)}</td>
                        <td className="numeric">{money(r.margin)}</td>
                        <td className="numeric">{r.foodCostPercent === null ? "—" : `${r.foodCostPercent} %`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="report-empty">Sin ventas en este periodo.</p>}
            <Pagination {...pagedRows} onPage={pagedRows.setPage} label="filas" />
          </div>

          <div className="report-block">
            <h3>Sugerido de compra y consumo</h3>
            {result.replenishment.length ? (
              <div className="report-scroll">
                <table>
                  <thead><tr><th>Insumo</th><th className="numeric">Stock</th><th className="numeric">Consumo</th><th className="numeric">Merma registrada</th><th className="numeric">Diferencia física</th><th className="numeric">Sugerido</th></tr></thead>
                  <tbody>
                    {pagedStock.pageItems.map(i => (
                      <tr key={i.id}>
                        <td>{i.name} ({i.unit})</td><td className="numeric">{i.stock}</td><td className="numeric">{i.consumed}</td><td className="numeric">{i.waste}</td>
                        <td className="numeric">{i.counted ? i.variance : "Sin conteo"}</td><td className="numeric">{i.suggested}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="report-empty">Aún no hay insumos con consumo o recetas en este periodo.</p>}
            <Pagination {...pagedStock} onPage={pagedStock.setPage} label="insumos" />
          </div>

          <div className="report-block">
            <h3>Turnos y diferencias de arqueo</h3>
            {result.shifts.length ? (
              <div className="report-scroll">
                <table>
                  <thead><tr><th>Apertura</th><th>Estado</th><th className="numeric">Fondo inicial</th><th>Diferencias del arqueo</th></tr></thead>
                  <tbody>
                    {pagedShifts.pageItems.map(s => (
                      <tr key={s.id}>
                        <td>{limaDate(s.openedAt)}</td>
                        <td>{s.closedAt ? `Cerrado ${limaDate(s.closedAt)}` : "Abierto"}</td>
                        <td className="numeric">{money(s.opening)}</td>
                        <td>
                          {s.difference
                            ? Object.entries(s.difference).filter(([, v]) => Number(v) !== 0).map(([m, v]) => `${methodLabel(m)}: ${money(v)}`).join(" · ") || "Sin diferencias"
                            : "Sin arqueo"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="report-empty">No hay turnos de caja en este periodo.</p>}
            <Pagination {...pagedShifts} onPage={pagedShifts.setPage} label="turnos" />
          </div>

          <div className="report-block">
            <h3>Alertas operativas</h3>
            {result.alerts.length
              ? <ul className="report-alerts">{pagedAlerts.pageItems.map(a => <li key={a.id}>{alertLabels[a.kind] ?? a.kind}</li>)}</ul>
              : <p className="report-empty">No hay alertas de conciliación pendientes.</p>}
            <Pagination {...pagedAlerts} onPage={pagedAlerts.setPage} label="alertas" />
          </div>
        </>
      )}
    </section>
  );
}
