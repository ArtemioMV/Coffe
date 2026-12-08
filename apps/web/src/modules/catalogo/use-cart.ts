"use client";
import { useEffect, useRef, useState } from "react";
import { cents, decimal } from "@restaurant/contracts";
import type { Product } from "@/lib/client";

export type CartLine = { productId: string; quantity: number; notes: string; optionIds?: string[] };
export type CartItem = CartLine & { product: Product; unitPrice: string };

export const MAX_QUANTITY = 30;
const MAX_NOTE = 200;

function readStored(storageKey: string): CartLine[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(stored)) return [];
    return stored
      .filter((i: CartLine) => typeof i.productId === "string" && Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= MAX_QUANTITY)
      .map((i: CartLine) => ({ productId: i.productId, quantity: i.quantity, notes: typeof i.notes === "string" ? i.notes.slice(0, MAX_NOTE) : "", optionIds: Array.isArray(i.optionIds) ? i.optionIds.filter(v => typeof v === "string").slice(0, 40) : [] }));
  } catch {
    return [];
  }
}

/** Carrito de la mesa guardado en el navegador. Cada cambio invalida la clave idempotente del envío. */
export function useCart(storageKey: string, products: Product[]) {
  const [stored, setStored] = useState<{ key: string; lines: CartLine[] }>();
  const ready = stored?.key === storageKey;
  const cart = ready ? stored.lines : [];
  const idempotencyKey = useRef("");

  useEffect(() => {
    setStored({ key: storageKey, lines: readStored(storageKey) });
  }, [storageKey]);

  function save(next: CartLine[]) {
    setStored({ key: storageKey, lines: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
    idempotencyKey.current = "";
  }

  function change(productId: string, delta: number) {
    const current = cart.find(i => i.productId === productId);
    if (!current) {
      if (delta > 0) save([...cart, { productId, quantity: 1, notes: "" }]);
      return;
    }
    save(
      cart
        .map(i => (i.productId === productId ? { ...i, quantity: Math.min(MAX_QUANTITY, i.quantity + delta) } : i))
        .filter(i => i.quantity > 0),
    );
  }

  function setNote(productId: string, notes: string) {
    save(cart.map(i => (i.productId === productId ? { ...i, notes: notes.slice(0, MAX_NOTE) } : i)));
  }
  function configure(productId: string, optionIds: string[]) {
    const current = cart.find(i => i.productId === productId);
    save(current ? cart.map(i => i.productId === productId ? { ...i, optionIds } : i) : [...cart, { productId, quantity: 1, notes: "", optionIds }]);
  }

  function clear() {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    setStored({ key: storageKey, lines: [] });
    idempotencyKey.current = "";
  }

  const items: CartItem[] = cart
    .map(line => {
      const product = products.find(p => p.id === line.productId);
      const extra = product?.groups?.flatMap(g => g.options).filter(o => line.optionIds?.includes(o.id)).reduce((sum, o) => sum + cents(o.priceExtra), 0) ?? 0;
      return { ...line, product, unitPrice: decimal((product ? cents(product.price) : 0) + extra) };
    })
    .filter((i): i is CartItem => !!i.product);
  const count = items.reduce((sum, i) => sum + i.quantity, 0);
  const total = items.reduce((sum, i) => sum + cents(i.unitPrice) * i.quantity, 0) / 100;
  const quantityOf = (productId: string) => cart.find(i => i.productId === productId)?.quantity ?? 0;

  return { ready, items, count, total, quantityOf, change, configure, setNote, clear, idempotencyKey };
}
