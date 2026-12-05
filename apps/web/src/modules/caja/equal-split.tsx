"use client";
import { useEffect, useState } from "react";
import { Button } from "@restaurant/ui";
import { decimal, money } from "@restaurant/contracts";
import { PanelButton } from "@/components/side-panel";

/** Reparte un saldo en N partes exactas en céntimos: las primeras llevan el céntimo sobrante. */
export function equalParts(dueCents: number, people: number) {
  const base = Math.floor(dueCents / people);
  const rest = dueCents - base * people;
  return Array.from({ length: people }, (_, i) => base + (i < rest ? 1 : 0));
}

/**
 * División en partes iguales (ARQUITECTURA_RESTAURANTE §13.5) en una ventana flotante. No guarda nada:
 * «Cobrar esta parte» cierra la ventana y deja el importe listo en el formulario de cobro.
 */
export function EqualSplit({ dueCents, onPick }: { dueCents: number; onPick: (amount: string) => void }) {
  const [people, setPeople] = useState(2);
  // Saldo de referencia fijo: las partes no cambian mientras se van cobrando.
  const [base, setBase] = useState(dueCents);
  const [picked, setPicked] = useState<number[]>([]);
  useEffect(() => {
    if (picked.length === 0) setBase(dueCents);
  }, [dueCents, picked.length]);
  if (dueCents <= 0) return null;
  const parts = equalParts(base, people);

  return (
    <PanelButton label="Partes iguales" title="Dividir en partes iguales" description={`Saldo dividido: ${money(decimal(base))}`} modal>
      {close => (
        <>
          <label className="split-people">
            Personas
            <input type="number" min={2} max={20} value={people} onChange={e => { setPeople(Math.min(20, Math.max(2, Number(e.target.value) || 2))); setBase(dueCents); setPicked([]); }} />
          </label>
          {base !== dueCents && (
            <p className="small-note">
              Ya se cobró una parte. <button type="button" className="text-link" onClick={() => { setBase(dueCents); setPicked([]); }}>Dividir el saldo actual ({money(decimal(dueCents))})</button>
            </p>
          )}
          <ul className="split-parts">
            {parts.map((part, i) => (
              <li key={i} className={picked.includes(i) ? "is-picked" : undefined}>
                <span>Persona {i + 1}</span>
                <strong>{money(decimal(part))}</strong>
                <Button type="button" variant="outline" disabled={part > dueCents} onClick={() => { onPick(decimal(part)); setPicked(old => [...new Set([...old, i])]); close(); }}>
                  Cobrar esta parte
                </Button>
              </li>
            ))}
          </ul>
          <p className="small-note">Cada parte se cobra por separado, con su propio medio de pago. Si una lleva un céntimo más es para que la suma dé exacto.</p>
        </>
      )}
    </PanelButton>
  );
}
