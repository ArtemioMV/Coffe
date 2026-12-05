"use client";
import type { Category } from "@/lib/client";

export const ALL = "all";

type Props = { categories: Category[]; selected: string; onSelect: (id: string) => void };

/** Lista de categorías con conteo de platos: columna lateral en escritorio, fila deslizable en móvil. */
export function CategoryNav({ categories, selected, onSelect }: Props) {
  const total = categories.reduce((sum, c) => sum + c.products.length, 0);
  const options = [
    { id: ALL, name: "Toda la carta", count: total },
    ...categories.map(c => ({ id: c.id, name: c.name, count: c.products.length }))
  ];
  return (
    <nav className="carta-categories" aria-label="Categorías de la carta">
      <h2>Categorías</h2>
      <ul>
        {options.map(option => (
          <li key={option.id}>
            <button
              type="button"
              aria-pressed={selected === option.id}
              className={selected === option.id ? "active" : undefined}
              onClick={() => onSelect(option.id)}
            >
              <span>{option.name}</span>
              <span className="cat-count">{option.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
