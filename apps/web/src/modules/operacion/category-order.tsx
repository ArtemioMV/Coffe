"use client";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import type { Execute, Meta } from "./types";
export function CategoryOrder({ categories, execute }: { categories: Meta["categories"]; execute: Execute }) {
  const [order, setOrder] = useState(categories), [drag, setDrag] = useState<string | null>(null);
  function move(id: string, position: number) {
    setOrder(old => { const item = old.find(c => c.id === id)!; const next = old.filter(c => c.id !== id); next.splice(position, 0, item); return next; });
  }
  return <div><p className="small-note">Arrastra las categorías o usa las flechas para cambiar su orden.</p><ol>{order.map((c, index) => <li key={c.id} draggable onDragStart={() => setDrag(c.id)} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (drag) move(drag, index); setDrag(null); }}><span>{c.name} </span><Button variant="ghost" aria-label={`Subir ${c.name}`} disabled={index === 0} onClick={() => move(c.id, index - 1)}>↑</Button><Button variant="ghost" aria-label={`Bajar ${c.name}`} disabled={index === order.length - 1} onClick={() => move(c.id, index + 1)}>↓</Button></li>)}</ol><Button onClick={() => void execute("categories/order", order.map(c => ({ id: c.id, version: c.version })), "PUT")}>Guardar orden de categorías</Button></div>;
}
