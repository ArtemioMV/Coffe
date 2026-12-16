"use client";
import { useState, type ReactNode } from "react";
import { SidePanel } from "./side-panel";
import { Pagination, usePaged } from "./pagination";
import { ActionMenu, type MenuAction } from "./action-menu";

/**
 * Lista paginada de registros editables: cada fila muestra su nombre y su menú «⋮». «Editar» abre el formulario
 * en un panel lateral; `render` recibe `close` para cerrarlo al guardar. `actions` agrega acciones propias.
 */
export function EntityList<T>({ items, getKey, getLabel, getName, render, entity, plural, action = "Editar", actions, empty = "Todavía no hay registros.", pageSize = 8, modal = true }: {
  items: T[];
  getKey: (item: T) => string;
  getLabel: (item: T) => ReactNode;
  /** Nombre en texto del registro, para el menú («Acciones de Bebidas»). */
  getName?: (item: T) => string;
  render: (item: T, close: () => void) => ReactNode;
  /** Nombre del tipo de registro para el título del panel, p. ej. «proveedor». */
  entity: string;
  /** Plural para la paginación («proveedores»); por defecto entidad + «s». */
  plural?: string;
  action?: string;
  actions?: (item: T) => (MenuAction | false | null | undefined)[];
  empty?: string;
  pageSize?: number;
  modal?: boolean;
}) {
  const paged = usePaged(items, pageSize);
  const [editing, setEditing] = useState<string | null>(null);
  const current = items.find(item => getKey(item) === editing);
  const close = () => setEditing(null);
  if (!items.length) return <p className="report-empty">{empty}</p>;
  return (
    <>
      <ul className="entity-list">
        {paged.pageItems.map(item => (
          <li key={getKey(item)}>
            <span className="entity-label">{getLabel(item)}</span>
            <ActionMenu label={`Acciones de ${getName?.(item) ?? entity}`} actions={[{ label: action, onSelect: () => setEditing(getKey(item)) }, ...(actions?.(item) ?? [])]} />
          </li>
        ))}
      </ul>
      <Pagination {...paged} onPage={paged.setPage} label={plural ?? `${entity}s`} />
      <SidePanel open={Boolean(current)} onClose={close} title={`${action} ${entity}`} modal={modal}>
        {current && render(current, close)}
      </SidePanel>
    </>
  );
}
