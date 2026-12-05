"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import { api, mutation, type User } from "@/lib/client";
import { PanelButton } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";
import { methodLabel } from "./payment-form";

type Data = {
  accounts: { id: string; tableName: string; status: string }[];
  series: { id: string; type: string; series: string }[];
  documents: { id: string; series: string; number: number; type: string; status: string; environment: string; providerReference: string | null; cdrDescription?: string | null; hasXml?: boolean; hasCdr?: boolean; annulled?: boolean; error: string | null }[];
  payments: { id: string; amount: string; method: string; order: { number: number }; refunds: { amount: string }[] }[];
  integrations: { fiscal: boolean; sunatDirect?: boolean; sunatEnv?: string; printing: boolean };
};
const docStatus: Record<string, string> = { ISSUED: "Aceptado por SUNAT", PENDING: "Por enviar", UNKNOWN: "Por confirmar con SUNAT", REVIEW: "Revisar", FAILED: "Falló (corregir y reintentar)", REJECTED: "Rechazado", INTERNAL: "Interno" };
const docType: Record<string, string> = { TICKET: "Ticket", BOLETA: "Boleta", FACTURA: "Factura", NOTA_CREDITO: "Nota de crédito" };

/** Documentos de venta y reembolsos: lista paginada; emitir y reembolsar en paneles laterales. */
export function FinancePanel({ user, refresh = 0, onMutate }: { user: User; refresh?: number; onMutate?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const keys = useRef<Record<string, string>>({});
  const load = () => api<Data>("operations/finance").then(setData);
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, [refresh]);
  const documents = usePaged(data?.documents ?? [], 8);

  async function action(scope: string, path: string, input: unknown, close?: () => void) {
    if (busy) return;
    setBusy(true);
    keys.current[scope] ||= crypto.randomUUID();
    try {
      await mutation(`operations/${path}`, input, "POST", { "Idempotency-Key": keys.current[scope] });
      delete keys.current[scope];
      await load();
      onMutate?.();
      setMessage("Operación registrada.");
      close?.();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface" aria-labelledby="documentos-titulo">
      <div className="table-head">
        <h2 id="documentos-titulo">Documentos y reembolsos</h2>
        {data && (
          <div className="order-actions">
            {user.role !== "SUPERVISOR" && (
              <PanelButton label="Emitir documento" title="Emitir documento" description="Un ticket es interno. Una boleta o factura solo cuenta como emitida tras la confirmación del proveedor.">
                {close => (
                  <form
                    onChange={() => { delete keys.current.document; }}
                    onSubmit={e => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const series = data.series.find(s => s.id === f.get("seriesId"));
                      if (series) void action("document", `accounts/${f.get("accountId")}/document`, { type: series.type, seriesId: series.id, customerDocument: f.get("customerDocument") || "", customerName: f.get("customerName") || "" }, close);
                    }}
                  >
                    <label>
                      Cuenta pagada
                      <select name="accountId" required>
                        <option value="">Selecciona</option>
                        {data.accounts.map(a => <option key={a.id} value={a.id}>Mesa {a.tableName} · {a.id.slice(-8)}</option>)}
                      </select>
                    </label>
                    <label>
                      Serie y tipo
                      <select name="seriesId" required>
                        <option value="">Selecciona</option>
                        {data.series.map(s => <option key={s.id} value={s.id}>{s.type} · {s.series}</option>)}
                      </select>
                    </label>
                    <div className="form-grid">
                      <label>DNI o RUC del receptor<input name="customerDocument" maxLength={20} /></label>
                      <label>Nombre o razón social<input name="customerName" maxLength={160} /></label>
                    </div>
                    <div className="order-actions">
                      <Button className="button-primary">Registrar emisión</Button>
                      <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                    </div>
                  </form>
                )}
              </PanelButton>
            )}
            {["ADMIN", "SUPERVISOR"].includes(user.role) && (
              <PanelButton label="Registrar reembolso" title="Reembolso autorizado" description="Se registra en tu turno abierto y revierte los puntos correspondientes.">
                {close => (
                  <form
                    onChange={() => { delete keys.current.refund; }}
                    onSubmit={e => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void action("refund", `payments/${f.get("paymentId")}/refund`, { amount: f.get("amount"), reason: f.get("reason"), reduceCharge: f.get("reduceCharge") === "on" }, close);
                    }}
                  >
                    <label>
                      Pago
                      <select name="paymentId" required>
                        <option value="">Selecciona</option>
                        {data.payments.map(p => <option key={p.id} value={p.id}>Pedido #{p.order.number} · {methodLabel(p.method)} · {money(p.amount)}{p.refunds.length ? " · con devoluciones" : ""}</option>)}
                      </select>
                    </label>
                    <label>Importe (S/)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
                    <label>Motivo<input name="reason" minLength={5} maxLength={300} required /></label>
                    <label><input name="reduceCharge" type="checkbox" defaultChecked /> Devolver consumo (reduce también el cargo)</label>
                    <p className="small-note">Si corriges un pago para volver a cobrarlo, desmarca la reducción del cargo.</p>
                    <div className="order-actions">
                      <Button className="button-primary">Registrar reembolso</Button>
                      <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                    </div>
                  </form>
                )}
              </PanelButton>
            )}
          </div>
        )}
      </div>

      {message && <p role="status" className="small-note">{message}</p>}
      {data && (
        <>
          <p className="small-note">
            Facturación electrónica: {data.integrations.sunatDirect ? `SUNAT directo (${data.integrations.sunatEnv === "prod" ? "Producción" : "Beta"})` : data.integrations.fiscal ? "configurada (externa)" : "requiere credenciales SUNAT"} · Impresión automática: {data.integrations.printing ? "configurada" : "requiere agente del local"}.
          </p>
          {documents.total ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Documento</th><th>Estado</th><th>Referencia</th><th><span className="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  {documents.pageItems.map(d => (
                    <tr key={d.id}>
                      <td><strong>{docType[d.type] ?? d.type} {d.series}-{d.number}</strong>{d.environment === "beta" && d.type !== "TICKET" && <small>Prueba (beta), sin valor tributario</small>}</td>
                      <td>{d.annulled ? "Anulado con nota de crédito" : docStatus[d.status] ?? d.status}{d.cdrDescription && <small>{d.cdrDescription}</small>}{d.error && <small>{d.error}</small>}</td>
                      <td>{d.providerReference ?? "—"}</td>
                      <td>
                        <div className="order-actions">
                          {d.type !== "TICKET" && <a className="text-link" href={`/panel/documento/${d.id}`}>Ver comprobante</a>}
                          {d.hasXml && <a className="text-link" href={`/api/v1/operations/documents/${d.id}/xml`}>XML</a>}
                          {d.hasCdr && <a className="text-link" href={`/api/v1/operations/documents/${d.id}/cdr`}>CDR</a>}
                          {d.status === "FAILED" && <Button variant="outline" disabled={busy} onClick={() => void action(`retry-${d.id}`, `documents/${d.id}/retry`, {})}>Reintentar</Button>}
                          {user.role === "ADMIN" && d.status === "ISSUED" && ["BOLETA", "FACTURA"].includes(d.type) && !d.annulled && (
                            <PanelButton label="Anular" title={`Anular ${docType[d.type]} ${d.series}-${d.number}`} description="Se emite una nota de crédito por el total. El comprobante queda anulado cuando SUNAT acepta la nota." modal>
                              {close => (
                                <form
                                  onChange={() => { delete keys.current[`nc-${d.id}`]; }}
                                  onSubmit={e => {
                                    e.preventDefault();
                                    const f = new FormData(e.currentTarget);
                                    void action(`nc-${d.id}`, `documents/${d.id}/credit-note`, { seriesId: f.get("seriesId"), reasonCode: f.get("reasonCode"), reason: f.get("reason") }, close);
                                  }}
                                >
                                  <label>
                                    Serie de la nota de crédito
                                    <select name="seriesId" required>
                                      <option value="">Selecciona</option>
                                      {data.series.filter(s => s.type === "NOTA_CREDITO" && s.series.startsWith(d.type === "FACTURA" ? "F" : "B")).map(s => <option key={s.id} value={s.id}>{s.series}</option>)}
                                    </select>
                                  </label>
                                  <label>
                                    Motivo
                                    <select name="reasonCode" required defaultValue="01">
                                      <option value="01">Anulación de la operación</option>
                                      <option value="02">Anulación por error en el RUC</option>
                                      <option value="06">Devolución total</option>
                                    </select>
                                  </label>
                                  <label>Detalle<input name="reason" minLength={5} maxLength={250} required /></label>
                                  <div className="order-actions">
                                    <Button className="button-primary">Emitir nota de crédito</Button>
                                    <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
                                  </div>
                                </form>
                              )}
                            </PanelButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="report-empty">Todavía no hay documentos emitidos.</p>}
          <Pagination {...documents} onPage={documents.setPage} label="documentos" />
        </>
      )}
    </section>
  );
}
