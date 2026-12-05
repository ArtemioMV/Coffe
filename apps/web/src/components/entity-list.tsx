"use client";
import type { ReactNode } from "react";
import { PanelButton } from "./side-panel";
import { Pagination, usePaged } from "./pagination";

/**
 * Lista paginada de registros editables: cada fila muestra su nombre y un botón que abre
 * el formulario en un panel lateral. Reemplaza las listas de acordeones (proveedores, zonas, categorías, PIN…).
 */
export function EntityList<T>({ items, getKey, getLabel, render, entity, plural, action = "Editar", empty = "Todavía no hay registros.", pageSize = 8 }: {
  items: T[];
  getKey: (item: T) => string;
  getLabel: (item: T) => ReactNode;
  render: (item: T) => ReactNode;
  /** Nombre del tipo de registro para el título del panel, p. ej. «proveedor». */
  entity: string;
  /** Plural para la paginación («proveedores»); por defecto entidad + «s». */
  plural?: string;
  action?: string;
  empty?: string;
  pageSize?: number;
}) {
  const paged = usePaged(items, pageSize);
  if (!items.length) return <p className="report-empty">{empty}</p>;
  return (
    <>
      <ul className="entity-list">
        {paged.pageItems.map(item => (
          <li key={getKey(item)}>
            <span className="entity-label">{getLabel(item)}</span>
            <PanelButton label={action} title={`${action} ${entity}`} variant="ghost">
              {render(item)}
            </PanelButton>
          </li>
        ))}
      </ul>
      <Pagination {...paged} onPage={paged.setPage} label={plural ?? `${entity}s`} />
    </>
  );
}
