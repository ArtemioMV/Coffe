"use client";
import { useEffect, useMemo, useState } from "react";

/** Página actual de una lista. Si la lista se achica (filtros, búsqueda), vuelve a una página válida. */
export function usePaged<T>(items: T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  useEffect(() => { if (page > pageCount) setPage(pageCount); }, [page, pageCount]);
  const current = Math.min(page, pageCount);
  const pageItems = useMemo(() => items.slice((current - 1) * pageSize, current * pageSize), [items, current, pageSize]);
  return { page: current, setPage, pageCount, pageItems, total: items.length, pageSize };
}

/** Números visibles: primera, última, la actual y sus vecinas; «…» en los huecos. */
function pages(current: number, count: number) {
  const set = new Set([1, count, current - 1, current, current + 1].filter(n => n >= 1 && n <= count));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push("…"); out.push(n); });
  return out;
}

/** Paginación accesible: «Anterior · 1 2 … 9 · Siguiente» y el rango mostrado. No se muestra si cabe en una página. */
export function Pagination({ page, pageCount, total, pageSize, onPage, label = "resultados" }: {
  page: number; pageCount: number; total: number; pageSize: number; onPage: (page: number) => void; label?: string;
}) {
  if (pageCount <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="pagination" aria-label={`Paginación de ${label}`}>
      <p className="pagination-range">{from}–{to} de {total} {label}</p>
      <div className="pagination-pages">
        <button type="button" className="pagination-step" disabled={page === 1} onClick={() => onPage(page - 1)}>Anterior</button>
        {pages(page, pageCount).map((n, i) => n === "…"
          ? <span key={`gap-${i}`} className="pagination-gap" aria-hidden>…</span>
          : <button key={n} type="button" className="pagination-page" aria-current={n === page ? "page" : undefined} aria-label={`Página ${n}`} onClick={() => onPage(n)}>{n}</button>)}
        <button type="button" className="pagination-step" disabled={page === pageCount} onClick={() => onPage(page + 1)}>Siguiente</button>
      </div>
    </nav>
  );
}
