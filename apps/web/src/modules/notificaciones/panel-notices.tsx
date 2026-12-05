"use client";
import { Button } from "@restaurant/ui";
import { dateTime, type Notice } from "@/lib/client";
import { SidePanel } from "@/components/side-panel";
import { Pagination, usePaged } from "@/components/pagination";

/** Bandeja de avisos del personal en panel lateral, paginada (antes empujaba la página hacia abajo). */
export function PanelNotices({ notices, onRead, busy, open, onClose }: {
  notices: Notice[];
  onRead: (id: string) => void;
  busy: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const paged = usePaged(notices, 10);
  const pending = notices.filter(n => !n.readAt && !n.acknowledgedAt).length;
  return (
    <SidePanel open={open} onClose={onClose} title="Notificaciones" description={pending ? `${pending} sin leer` : "Todo al día"}>
      <section id="notificaciones" className="notice-list" aria-label="Notificaciones">
        {!notices.length && <p className="report-empty">No hay notificaciones todavía.</p>}
        {paged.pageItems.map(notice => (
          <article key={notice.id} className={notice.readAt || notice.acknowledgedAt ? "notice read" : "notice"}>
            <div>
              <strong>{notice.title}</strong>
              {notice.body && <p>{notice.body}</p>}
              <small>{dateTime(notice.createdAt)}</small>
            </div>
            {notice.acknowledgedAt ? (
              <span className="badge">Resuelto</span>
            ) : !notice.readAt && (
              <Button variant="ghost" onClick={() => onRead(notice.id)} disabled={busy}>Marcar leído</Button>
            )}
          </article>
        ))}
        <Pagination {...paged} onPage={paged.setPage} label="avisos" />
      </section>
    </SidePanel>
  );
}
