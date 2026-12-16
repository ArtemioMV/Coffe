"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@restaurant/ui";
import { api, dateTime, mutation, type Run, type Table, type User } from "@/lib/client";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Select } from "@/components/select";
import { TransferPanel } from "./table-transfer";

type Dialog = "code" | "history" | "qr" | "edit" | "move" | "rotate" | "deactivate" | null;

/** Quién puede atender la mesa y si la atención abierta es suya (mozo asignado, supervisión o administración). */
export function tableRights(table: Table, user: User) {
  const attention = table.attentions[0];
  return {
    attention,
    canServe: ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role),
    own: ["ADMIN", "SUPERVISOR"].includes(user.role) || attention?.waiterId === user.id
  };
}

/** Con entregas y saldo al día, liberar la mesa es la acción principal: se muestra a la vista, fuera del menú. */
export function canCloseTable(table: Table, user: User, resolved: boolean) {
  const { attention, own } = tableRights(table, user);
  return Boolean(attention && resolved && (["ADMIN", "SUPERVISOR", "CASHIER"].includes(user.role) || (user.role === "WAITER" && own)));
}
export const closeLabel = (user: User) => user.role === "WAITER" ? "Liberar mesa" : "Cerrar atención";
export function closeTable(table: Table, run: Run) {
  const attention = table.attentions[0];
  if (attention) void run(() => mutation(`tables/${table.id}/close`, { attentionId: attention.id }), `Mesa ${table.name} libre.`);
}

/**
 * Menú «⋮» de una mesa: todas sus acciones secundarias y las ventanas que abren. La acción principal
 * («Abrir atención» o «Tomar pedido») queda a la vista fuera del menú.
 * `resolved`: entregas y saldo al día (requisito para cerrar la atención).
 * `primaryVisible`: la vista ya muestra la acción principal (detalle del salón); en la lista no, y el cierre va en el menú.
 */
export function TableMenu({ table, tables, user, run, busy, resolved, primaryVisible = false }: { table: Table; tables: Table[]; user: User; run: Run; busy: boolean; resolved: boolean; primaryVisible?: boolean }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const { attention, canServe, own } = tableRights(table, user);
  const admin = user.role === "ADMIN";
  const toggle = (active: boolean) => void run(() => mutation(`tables/${table.id}`, { active }, "PATCH"), active ? `Mesa ${table.name} activada.` : `Mesa ${table.name} desactivada.`);

  return (
    <>
      <ActionMenu label={`Acciones de la mesa ${table.name}`} actions={[
        canServe && table.active && { label: "Ver QR", onSelect: () => setDialog("qr") },
        canServe && attention && own && { label: "Código de visita", onSelect: () => setDialog("code") },
        attention && own && canServe && attention.status === "OPEN" && { label: "Pedir cuenta", onSelect: () => void run(() => mutation(`accounts/${attention.id}/request-bill`, { version: attention.version }), `Mesa ${table.name}: cuenta pedida.`) },
        attention && own && canServe && attention.status === "BILL_REQUESTED" && { label: "Reabrir cuenta", onSelect: () => void run(() => mutation(`accounts/${attention.id}/reopen`, { version: attention.version }), `Mesa ${table.name}: cuenta reabierta.`) },
        attention && own && ["ADMIN", "SUPERVISOR", "WAITER"].includes(user.role) && attention.status === "OPEN" && { label: "Cambiar o juntar mesa", onSelect: () => setDialog("move") },
        !primaryVisible && canCloseTable(table, user, resolved) && { label: closeLabel(user), onSelect: () => closeTable(table, run) },
        table.recentAttentions?.length > 0 && { label: "Historial de la mesa", onSelect: () => setDialog("history") },
        admin && { label: "Editar datos de la mesa", onSelect: () => setDialog("edit") },
        admin && !table.active && { label: "Activar mesa", onSelect: () => toggle(true) },
        admin && table.active && { label: "Renovar QR", danger: true, onSelect: () => setDialog("rotate") },
        admin && table.active && !attention && { label: "Desactivar mesa", danger: true, onSelect: () => setDialog("deactivate") }
      ]} />

      <SidePanel open={dialog === "qr"} onClose={close} title={`QR de la mesa ${table.name}`} modal>
        {dialog === "qr" && (
          <div className="qr-sheet mesa-qr">
            <p>Escanea, elige y envía tu pedido. Tu mozo lo confirmará antes de enviarlo a cocina.</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG generado por la API */}
            <img src={`/api/v1/tables/${table.id}/qr`} width={210} height={210} alt={`Código QR para pedir en la mesa ${table.name}`} />
            <div className="order-actions qr-actions">
              <Button asChild variant="outline"><Link href={`/panel/mesas/${table.id}`}>Abrir hoja para imprimir</Link></Button>
            </div>
          </div>
        )}
      </SidePanel>

      <SidePanel open={dialog === "code"} onClose={close} title={`Código de visita · Mesa ${table.name}`} modal>
        {dialog === "code" && attention && <GuestCode attentionId={attention.id} />}
      </SidePanel>

      <SidePanel open={dialog === "history"} onClose={close} title={`Mesa ${table.name} · últimas atenciones`} modal>
        <ul className="feedback-list">{table.recentAttentions?.map(entry => (
          <li key={entry.id}>{entry.waiter.name} · {dateTime(entry.openedAt)} – {dateTime(entry.closedAt)}</li>
        ))}</ul>
      </SidePanel>

      <SidePanel open={dialog === "edit"} onClose={close} title={`Editar la mesa ${table.name}`} description="El QR impreso sigue funcionando: cambiar el nombre, la zona o los asientos no lo invalida." modal>
        {dialog === "edit" && <TableForm table={table} busy={busy} onCancel={close} onSubmit={values => void run(async () => {
          await mutation(`tables/${table.id}`, values, "PATCH");
          close();
        }, `Mesa ${values.name} actualizada.`)} />}
      </SidePanel>

      <TransferPanel open={dialog === "move"} onClose={close} table={table} tables={tables} user={user} run={run} busy={busy} />

      <ConfirmDialog open={dialog === "rotate"} onClose={close} title={`¿Renovar el QR de la mesa ${table.name}?`} confirmLabel="Generar QR nuevo" danger busy={busy}
        onConfirm={() => void run(() => mutation(`tables/${table.id}/rotate-qr`, {}), `QR de la mesa ${table.name} renovado: imprime la hoja nueva.`)}>
        <p>El código impreso actual dejará de funcionar de inmediato y habrá que imprimir uno nuevo.</p>
        {attention && <p><strong>Hay clientes en atención en esta mesa:</strong> si tienen la carta abierta desde el QR, tendrán que escanear el nuevo.</p>}
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "deactivate"} onClose={close} title={`¿Desactivar la mesa ${table.name}?`} confirmLabel="Desactivar mesa" danger busy={busy} onConfirm={() => toggle(false)}>
        <p>Su QR deja de aceptar pedidos y no se podrá abrir atención en ella. Puedes activarla otra vez desde este mismo menú.</p>
      </ConfirmDialog>
    </>
  );
}

/**
 * Nombre, zona y asientos. Alta y edición usan el mismo formulario. La zona se elige entre las registradas:
 * crearlas, renombrarlas o desactivarlas se hace solo en Gestión → Zonas (antes se escribían aquí a mano).
 */
export function TableForm({ table, busy, onSubmit, onCancel, submitLabel = "Guardar mesa" }: {
  table?: Table;
  busy: boolean;
  onSubmit: (values: { name: string; zone: string; seats: number }) => void;
  onCancel: () => void;
  submitLabel?: string;
}) {
  const [zones, setZones] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<{ zones: { name: string }[] }>("tables/zones", { signal: controller.signal })
      .then(r => setZones(r.zones.map(z => z.name)))
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  // Una mesa en una zona desactivada la conserva al editar otros datos.
  const options = zones && table && !zones.includes(table.zone) ? [table.zone, ...zones] : zones ?? [];
  if (error) return <p role="alert" className="error-banner">{error}</p>;
  if (!zones) return <p role="status">Cargando zonas…</p>;
  if (!options.length) return (
    <>
      <p className="info-banner">Todavía no hay zonas. Créalas en Gestión del restaurante → Zonas, estaciones y plano; luego agrega la mesa.</p>
      <div className="order-actions"><Button type="button" variant="ghost" onClick={onCancel}>Cerrar</Button></div>
    </>
  );
  return (
    <form onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      onSubmit({ name: String(data.get("name")).trim(), zone: String(data.get("zone")), seats: Number(data.get("seats")) });
    }}>
      <label>Nombre o número<input name="name" required maxLength={40} placeholder="Ej.: Terraza 5" defaultValue={table?.name} /></label>
      <div className="form-grid">
        <label>Zona<Select name="zone" required defaultValue={table?.zone ?? options[0]} options={options.map(zone => ({ value: zone, label: zone }))} /></label>
        <label>Asientos<input name="seats" type="number" min="1" max="50" required defaultValue={table?.seats ?? 4} /></label>
      </div>
      <p className="small-note">Las zonas se crean y renombran en Gestión del restaurante → Zonas, estaciones y plano.</p>
      <div className="order-actions">
        <Button className="button-primary" disabled={busy}>{submitLabel}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}

function GuestCode({ attentionId }: { attentionId: string }) {
  const [result, setResult] = useState<{ code: string } | { error: string }>();
  useEffect(() => {
    const controller = new AbortController();
    api<{ code: string }>(`accounts/${attentionId}/guest-code`, { signal: controller.signal })
      .then(setResult)
      .catch(error => { if (!controller.signal.aborted) setResult({ error: error.message }); });
    return () => controller.abort();
  }, [attentionId]);
  if (!result) return <p role="status">Consultando código…</p>;
  if ("error" in result) return <p role="alert">{result.error}</p>;
  return <><p>Compártelo con los clientes de esta mesa para que vean y puedan pedir su cuenta desde la carta.</p><p><strong aria-label="Código de visita">{result.code}</strong></p></>;
}
