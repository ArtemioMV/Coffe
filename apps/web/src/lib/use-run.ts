"use client";
import { useCallback, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { sessionExpired, type Run } from "./client";

/**
 * Acciones del panel con un solo comportamiento en todas las pantallas:
 * - una a la vez: el candado es una referencia, así un doble clic antes de que React repinte no envía dos veces;
 * - al terminar bien avisa (`success`; «Cambios guardados.» por omisión; `false` = sin aviso) y ejecuta `after` (recargar);
 * - si falla, un solo aviso de error; si la sesión venció, lo maneja `onSessionExpired` (vuelve al ingreso).
 * `run()` sin tarea solo recarga.
 */
export function useRun(after: () => unknown, onSessionExpired?: (error: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const run = useCallback(async (task?: () => Promise<unknown>, success?: string | false) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    let saved = false;
    try {
      await task?.();
      saved = Boolean(task);
      if (task && success !== false) toast(success || "Cambios guardados.");
      await after();
    } catch (e) {
      if (onSessionExpired && sessionExpired(e)) onSessionExpired(e);
      else if (saved && success !== false) toast("El cambio se guardó, pero no se pudo actualizar la vista.", "notice");
      else toast((e as Error).message || "No se pudo completar la acción.", "error");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, [after, onSessionExpired]);
  // Con la tarea opcional también cumple el tipo `Run` que reciben los componentes hijos.
  return { run: run satisfies Run, busy };
}
