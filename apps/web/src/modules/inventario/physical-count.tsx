"use client";
import { useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type Run } from "@/lib/client";
import { Select } from "@/components/select";
import type { Ingredient } from "./types";

/**
 * Conteo físico: deja el saldo igual a lo contado en el almacén. Es la única forma de corregir el stock a mano
 * (antes también había un «ajuste» libre en Inventario y el conteo vivía aparte, en Gestión).
 */
export function PhysicalCount({ ingredients, run, busy, close }: { ingredients: Ingredient[]; run: Run; busy: boolean; close: () => void }) {
  const [id, setId] = useState("");
  const active = ingredients.filter(i => i.active);
  const ingredient = active.find(i => i.id === id);
  return (
    <form onSubmit={e => {
      e.preventDefault();
      if (!ingredient) return;
      const form = new FormData(e.currentTarget);
      const values = { ingredientId: ingredient.id, version: ingredient.version, counted: String(form.get("counted")), reason: String(form.get("reason")).trim() };
      void run(async () => {
        await mutation("operations/count", values, "POST", { "Idempotency-Key": crypto.randomUUID() });
        close();
      }, `Conteo de ${ingredient.name} registrado.`);
    }}>
      <label>Insumo<Select value={id} onChange={e => setId(e.target.value)} required placeholder="Elige el insumo" options={active.map(i => ({ value: i.id, label: `${i.name} (${i.unit})` }))} /></label>
      {ingredient && <p className="small-note">Saldo en el sistema: {ingredient.stock} {ingredient.unit}. La diferencia queda registrada como conteo.</p>}
      <label>Cantidad contada{ingredient ? ` (${ingredient.unit})` : ""}<input name="counted" type="number" min="0" step="0.001" required /></label>
      <label>Motivo o acta de conteo<input name="reason" required minLength={5} maxLength={300} /></label>
      <div className="order-actions">
        <Button className="button-primary" disabled={busy || !ingredient}>Registrar conteo</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}
