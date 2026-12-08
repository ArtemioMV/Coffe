"use client";
import { useEffect, useRef, useState } from "react";
import { validDni, validRuc } from "@restaurant/contracts";
import { api } from "@/lib/client";
import type { LookupResult } from "./document-lookup";

export type LookupState = { status: "idle" | "loading" | "found" | "error"; result?: LookupResult; message?: string };

/**
 * Consulta el DNI (boleta) o el RUC (factura) en cuanto el número está completo y es válido,
 * y entrega el nombre o la razón social con `onFound`. Cancela la consulta anterior si el número cambia.
 * Sin consulta configurada (`enabled` falso) no hace nada: los datos se escriben a mano.
 */
export function useDocumentLookup(kind: "DNI" | "RUC" | null, number: string, enabled: boolean, onFound: (result: LookupResult) => void): LookupState {
  const [state, setState] = useState<LookupState>({ status: "idle" });
  const found = useRef(onFound);
  useEffect(() => { found.current = onFound; });
  const ready = enabled && kind !== null && (kind === "DNI" ? validDni(number) : validRuc(number));

  useEffect(() => {
    if (!ready || !kind) { setState({ status: "idle" }); return; }
    const controller = new AbortController();
    setState({ status: "loading" });
    api<LookupResult>(`operations/lookup/${kind.toLowerCase()}/${number}`, { signal: controller.signal })
      .then(result => { setState({ status: "found", result }); found.current(result); })
      .catch((e: Error) => { if (!controller.signal.aborted) setState({ status: "error", message: e.message }); });
    return () => controller.abort();
  }, [ready, kind, number]);

  return state;
}
