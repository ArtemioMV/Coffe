"use client";
import { useEffect, useState } from "react";
import { Button } from "@restaurant/ui";
import { api, mutation, dateTime, type Run } from "@/lib/client";
import { SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";

type Claim = { id: string; number: number; name: string; email: string; kind: string; status: string; detail: string; request: string; response: string | null; createdAt: string; deadline: { dueDate: string; overdue: boolean; businessDaysLeft: number; calendarMissing: boolean } };

const claimStatus: Record<string, string> = { RECIBIDO: "Por responder", RESPONDIDO: "Respondida" };
const emptyFeedback = { claims: [], suggestions: [], ratings: [] };
/** AAAA-MM-DD → DD/MM/AAAA (el vencimiento ya viene calculado en hora de Lima). */
const day = (iso: string) => iso.split("-").reverse().join("/");

export function FeedbackView({ run, refresh, busy }: { run: Run; refresh: number; busy: boolean }) {
  const [data, setData] = useState<{
    claims: Claim[];
    suggestions: { id: string; message: string; contact: string; status: string }[];
    ratings: { id: string; score: number; comment: string }[];
  } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Claim | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<NonNullable<typeof data>>("feedback", { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setData(result);
        setError("");
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [refresh]);

  const inbox = data ?? emptyFeedback;
  const claims = usePaged(inbox.claims, 8);
  const suggestions = usePaged(inbox.suggestions, 6);
  const ratings = usePaged(inbox.ratings, 6);

  if (!data) return error ? <p role="alert" className="error-banner">{error}</p> : <p role="status">Cargando la bandeja…</p>;

  return (
    <>
      {error && <p role="alert" className="error-banner">{error}</p>}
      <section className="surface" aria-labelledby="libro-titulo">
        <div className="table-head"><h2 id="libro-titulo">Libro de Reclamaciones</h2></div>
        <div className="table-scroll" role="region" aria-label="Hojas de reclamación" tabIndex={0}>
        <table>
          <thead><tr><th>Hoja</th><th className="hide-narrow">Tipo</th><th>Consumidor</th><th className="hide-narrow">Fecha</th><th className="hide-narrow">Vence</th><th className="hide-narrow">Estado</th><th aria-label="Acciones" /></tr></thead>
          <tbody>
            {claims.pageItems.map(c => (
              <tr key={c.id}>
                <td><strong>#{c.number}</strong></td>
                <td className="hide-narrow">{c.kind}</td>
                <td>{c.name}<small>{c.email}</small><small className="show-narrow">{c.kind} · {claimStatus[c.status] ?? c.status}</small></td>
                <td className="hide-narrow">{dateTime(c.createdAt)}</td>
                <td className="hide-narrow">{c.response ? "—" : c.deadline.overdue
                  ? <span className="badge status-rejected">{c.deadline.calendarMissing ? "Pasó la fecha estimada" : "Vencida"} · {day(c.deadline.dueDate)}</span>
                  : `${day(c.deadline.dueDate)} · ${c.deadline.businessDaysLeft} día(s) hábil(es)`}
                  {!c.response && c.deadline.calendarMissing && <small>Estimado: faltan feriados en Configuración</small>}</td>
                <td className="hide-narrow"><span className={`badge ${c.response ? "status-ready" : "status-awaiting_waiter"}`}>{claimStatus[c.status] ?? c.status}</span></td>
                <td><Button variant="outline" onClick={() => setOpen(c)}>{c.response ? "Ver hoja" : "Ver y responder"}</Button></td>
              </tr>
            ))}
            {!claims.total && <tr><td colSpan={7}>No hay hojas registradas.</td></tr>}
          </tbody>
        </table>
        </div>
        <Pagination {...claims} onPage={claims.setPage} label="hojas" />
      </section>

      <SidePanel open={Boolean(open)} onClose={() => setOpen(null)} title={open ? `Hoja #${open.number} · ${open.kind}` : "Hoja"} description={open ? `${open.name} · ${open.email} · ${dateTime(open.createdAt)}` : undefined} wide>
        {open && (
          <>
            <h3>Detalle</h3>
            <p className="preserve-text">{open.detail}</p>
            <h3>Pedido del consumidor</h3>
            <p className="preserve-text">{open.request}</p>
            {open.response ? (
              <>
                <h3>Respuesta registrada</h3>
                <p className="preserve-text">{open.response}</p>
              </>
            ) : (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  const values = Object.fromEntries(new FormData(e.currentTarget));
                  void run(async () => { await mutation(`claims/${open.id}`, values, "PATCH"); setOpen(null); }, `Respuesta a la hoja #${open.number} registrada.`);
                }}
              >
                <label>Respuesta al consumidor<textarea name="response" required minLength={10} maxLength={4000} rows={6} /></label>
                <div className="order-actions">
                  <Button className="button-primary" disabled={busy}>Registrar respuesta y tramitar correo</Button>
                  <Button type="button" variant="ghost" onClick={() => setOpen(null)}>Cancelar</Button>
                </div>
                <p className="small-note">El registro de respuesta no demuestra la entrega del correo. Revisa las entregas pendientes del worker.</p>
              </form>
            )}
          </>
        )}
      </SidePanel>

      <div className="feedback-columns">
        <section className="surface" aria-labelledby="sugerencias-titulo">
          <h2 id="sugerencias-titulo">Sugerencias</h2>
          {!suggestions.total && <p className="report-empty">No hay sugerencias todavía.</p>}
          <ul className="feedback-list">
            {suggestions.pageItems.map(s => (
              <li key={s.id}>
                <p className="preserve-text">{s.message}</p>
                <small className="preserve-text">{s.contact || "Anónima"}</small>
              </li>
            ))}
          </ul>
          <Pagination {...suggestions} onPage={suggestions.setPage} label="sugerencias" />
        </section>

        <section className="surface" aria-labelledby="valoraciones-titulo">
          <h2 id="valoraciones-titulo">Valoraciones</h2>
          {!ratings.total && <p className="report-empty">Aún no hay valoraciones registradas.</p>}
          <ul className="feedback-list">
            {ratings.pageItems.map(r => (
              <li key={r.id}>
                <strong aria-label={`${r.score} de 5`}>{"★".repeat(r.score)}<span className="rating-off">{"★".repeat(5 - r.score)}</span></strong>
                <p>{r.comment || "Sin comentario adicional."}</p>
              </li>
            ))}
          </ul>
          <Pagination {...ratings} onPage={ratings.setPage} label="valoraciones" />
        </section>
      </div>
    </>
  );
}
