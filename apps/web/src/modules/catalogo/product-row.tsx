"use client";
import { Check, Plus } from "lucide-react";
import { Button } from "@restaurant/ui";
import { money } from "@restaurant/contracts";
import type { Product } from "@/lib/client";
import { useState } from "react";
import { cents, decimal } from "@restaurant/contracts";

type Props = {
  product: Product;
  quantity: number;
  disabled?: boolean;
  onAdd: (optionIds: string[]) => void;
};

export function ProductRow({ product, quantity, disabled, onAdd }: Props) {
  const added = quantity > 0;
  const [selected, setSelected] = useState<string[]>([]);
  const groups = product.groups ?? [];
  const valid = groups.every(g => { const count = g.options.filter(o => selected.includes(o.id)).length; return count >= g.minimum && count <= g.maximum; });
  const price = decimal(cents(product.price) + groups.flatMap(g => g.options).filter(o => selected.includes(o.id)).reduce((sum, o) => sum + cents(o.priceExtra), 0));

  return (
    <article className={`product-row ${added ? "product-in-cart" : ""}`} tabIndex={-1}>
      <div className="product-info">
        {product.imageUrl && <img src={product.imageUrl} alt={product.name} width={160} height={110} loading="lazy" className="product-photo" />}
        <div className="product-title-line">
          <h3>{product.name}</h3>
        </div>
        {product.description && <p>{product.description}</p>}
        {!!product.allergens?.length && <small>Alérgenos informados: {product.allergens.join(", ")}</small>}
        {!!product.tags?.length && <small>{product.tags.join(" · ")}</small>}
        {groups.map(g => <fieldset key={g.id} className="product-options"><legend>{g.name} · {g.minimum}–{g.maximum} opciones</legend>
          {g.options.map(o => <label key={o.id}><input type="checkbox" checked={selected.includes(o.id)} onChange={e => setSelected(old => e.target.checked ? [...old, o.id] : old.filter(id => id !== o.id))} />{o.name}{cents(o.priceExtra) > 0 ? ` (+${money(o.priceExtra)})` : ""}</label>)}
        </fieldset>)}
      </div>

      <div className="product-buy">
        <strong>{money(price)}</strong>
        {!product.available ? (
          <span className="badge">Agotado</span>
        ) : added && !groups.length ? (
          <span className="product-added-pill" aria-label={`En tu pedido: ${quantity}`}>
            <Check size={13} aria-hidden /> En pedido · ×{quantity}
          </span>
        ) : (
          <Button
            variant="outline"
            disabled={disabled || !valid}
            onClick={event => {
              event.currentTarget.closest("article")?.focus({ preventScroll: true });
              onAdd(selected);
            }}
            aria-label={`Agregar ${product.name}`}
          >
            <Plus aria-hidden /> {added ? "Actualizar opciones" : "Agregar"}
          </Button>
        )}
      </div>
    </article>
  );
}
