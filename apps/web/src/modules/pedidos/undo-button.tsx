"use client";
import { useEffect, useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type Order } from "@/lib/client";
export function UndoButton({ item, run, busy }: { item: Order["items"][number] & { preparedAt?: string | null; readyAt?: string | null }; run: (work: () => Promise<unknown>) => Promise<void>; busy: boolean }) {
  const since = item.status === "READY" ? item.readyAt : item.status === "PREPARING" ? item.preparedAt : null;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const remaining = since ? 10000 - (Date.now() - new Date(since).getTime()) : 0;
    setVisible(remaining > 0 && !item.acknowledgedAt);
    const timer = setTimeout(() => setVisible(false), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [since, item.acknowledgedAt]);
  return visible ? <Button variant="ghost" disabled={busy} onClick={() => void run(() => mutation(`operations/items/${item.id}/undo`, { version: item.version }))}>Deshacer marcado</Button> : null;
}
