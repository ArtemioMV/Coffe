"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Button } from "@restaurant/ui";
import type { Execute } from "./types";
import { PanelButton } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import { DisclosureSummary } from "@/components/disclosure-summary";
import { alertLabels } from "@/modules/reportes/panel";

type State = {
  state: { status: string; database: string; redis: string };
  pending: number;
  events: { id: string; type: string; attempts: number; failed: boolean }[];
  alerts: { id: string; kind: string }[];
};

export function DiagnosticsPanel({ execute, refresh = 0 }: { execute: Execute; refresh?: number }) {
  const [data, setData] = useState<State | null>(null);
  const [audit, setAudit] = useState<{ id: string; action: string; actorId: string; resource: string }[]>([]);
  const [error, setError] = useState("");
  const pagedEvents = usePaged(data?.events ?? [], 8);
  const pagedAlerts = usePaged(data?.alerts ?? [], 8);

  useEffect(() => {
    void Promise.all([
      api<State>("operations/diagnostics"),
      api<{ entries: typeof audit }>("operations/audit")
    ])
      .then(([state, result]) => {
        setData(state);
        setAudit(result.entries);
        setError("");
      })
      .catch(e => setError(e.message));
  }, [refresh]);

  return (
    <section className="surface">
      <h2>Operación y auditoría</h2>
      {error && <p role="alert" className="error-banner">{error}</p>}
      {data && (
        <>
          <p className="small-note">Base: {data.state.database} · Redis: {data.state.redis} · Outbox pendiente: {data.pending}</p>
          {pagedEvents.total > 0 && (
            <>
              <ul className="entity-list">
                {pagedEvents.pageItems.map(e => (
                  <li key={e.id}>
                    <span className="entity-label">{e.type}<small> · Intentos {e.attempts} · {e.failed ? "Entrega fallida" : "Pendiente"}</small></span>
                    <Button variant="outline" onClick={() => void execute(`outbox/${e.id}/retry`, {})}>Reintentar entrega</Button>
                  </li>
                ))}
              </ul>
              <Pagination {...pagedEvents} onPage={pagedEvents.setPage} label="eventos" />
            </>
          )}
          {pagedAlerts.total > 0 && (
            <details>
              <DisclosureSummary>Alertas operativas ({pagedAlerts.total})</DisclosureSummary>
              <ul className="report-alerts">
                {pagedAlerts.pageItems.map(a => <li key={a.id}>{alertLabels[a.kind] ?? a.kind}</li>)}
              </ul>
              <Pagination {...pagedAlerts} onPage={pagedAlerts.setPage} label="alertas" />
            </details>
          )}
        </>
      )}
      <div className="section-actions">
        <PanelButton label="Ver auditoría" title="Últimas acciones auditadas" description="Quién hizo qué y cuándo." wide>
          <AuditTable entries={audit} />
        </PanelButton>
      </div>
    </section>
  );
}

/** Auditoría paginada dentro del panel lateral. */
function AuditTable({ entries }: { entries: { id: string; action: string; actorId: string; resource: string }[] }) {
  const paged = usePaged(entries, 15);
  if (!entries.length) return <p className="report-empty">Sin acciones registradas.</p>;
  return (
    <>
      <div className="table-scroll">
        <table>
          <caption className="sr-only">Últimas acciones auditadas</caption>
          <thead><tr><th>Acción</th><th className="hide-narrow">Responsable</th><th className="hide-narrow">Recurso</th></tr></thead>
          <tbody>
            {paged.pageItems.map(e => (
              <tr key={e.id}>
                <td><strong>{e.action}</strong><small className="show-narrow">{e.actorId} · {e.resource}</small></td>
                <td className="hide-narrow">{e.actorId}</td>
                <td className="hide-narrow">{e.resource}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination {...paged} onPage={paged.setPage} label="acciones" />
    </>
  );
}
