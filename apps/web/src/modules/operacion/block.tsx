import type { ReactNode } from "react";

/**
 * Bloque de Gestión: título, botones «Agregar…» a la derecha (abren panel lateral) y la lista debajo.
 * Sustituye a los formularios abiertos uno tras otro, que hacían de la pantalla un muro de campos.
 */
export function Block({ title, actions, note, children }: { title: string; actions?: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <section className="surface">
      <div className="table-head">
        <h2>{title}</h2>
        {actions && <div className="order-actions">{actions}</div>}
      </div>
      {note && <p className="small-note">{note}</p>}
      {children}
    </section>
  );
}
