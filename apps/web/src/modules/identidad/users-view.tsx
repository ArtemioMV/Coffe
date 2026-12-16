"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, type Run, type User } from "@/lib/client";
import { Pagination, usePaged } from "@/components/pagination";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PanelButton, SidePanel } from "@/components/side-panel";
import { Select } from "@/components/select";
import { roleNames } from "@/lib/roles";

type Person = User & { active: boolean };

/** Funciones que se pueden dar al personal desde aquí (los clientes se registran solos). */
const staffRoles = ["SUPERVISOR", "WAITER", "KITCHEN", "CASHIER", "ADMIN"] as const;
/** Administración ingresa solo con contraseña: el servidor no acepta PIN para esa cuenta. */
const usesPin = (u: Person) => u.active && u.role !== "ADMIN" && u.role !== "CUSTOMER";

export function UsersView({ run, refresh, busy, user }: { run: Run; refresh: number; busy: boolean; user: User }) {
  const [users, setUsers] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  // Cambiar el rol o desactivar a alguien se confirma: antes el rol cambiaba con solo mover el selector.
  const [roleFor, setRoleFor] = useState<Person | null>(null);
  const [disabling, setDisabling] = useState<Person | null>(null);
  const [pinFor, setPinFor] = useState<Person | null>(null);

  useEffect(() => {
    api<{ users: Person[] }>("users").then(r => { setUsers(r.users); setLoaded(true); setError(""); }).catch(e => setError(e.message));
  }, [refresh]);

  const term = query.trim().toLocaleLowerCase("es");
  const paged = usePaged(users.filter(u => !term || `${u.name} ${u.email}`.toLocaleLowerCase("es").includes(term)), 10);
  const roleLabel = (role: string) => (roleNames as Record<string, string>)[role] ?? role;

  return (
    <section className="surface" aria-labelledby="usuarios-titulo" aria-busy={!loaded}>
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="table-head">
        <h2 id="usuarios-titulo">Usuarios</h2>
        <div className="table-filters">
          <label className="search-field table-search">
            <Search aria-hidden />
            <span className="sr-only">Buscar por nombre o correo</span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar nombre o correo" />
          </label>
          <PanelButton label="Dar de alta personal" title="Nueva cuenta del personal" description="Entrega la contraseña inicial a la persona; podrá cambiarla en Mi perfil." modal variant="default" className="button-primary">
            {close => <NewStaffForm busy={busy} onCancel={close} onSubmit={values => void run(async () => { await mutation("operations/staff", values); close(); }, `Cuenta de ${values.name} creada.`)} />}
          </PanelButton>
        </div>
      </div>
      <div className="table-scroll"><table>
        <caption className="sr-only">Usuarios del sistema</caption>
        <thead><tr><th>Persona</th><th className="hide-narrow">Rol</th><th className="hide-narrow">Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>
          {paged.pageItems.map(u => (
            <tr key={u.id}>
              <td><strong>{u.name}</strong><small>{u.email}</small><small className="show-narrow">{roleLabel(u.role)} · {u.active ? "Activo" : "Desactivado"}</small></td>
              <td className="hide-narrow">{roleLabel(u.role)}</td>
              <td className="hide-narrow"><span className={`badge ${u.active ? "status-ready" : "status-rejected"}`}>{u.active ? "Activo" : "Desactivado"}</span></td>
              <td>
                <div className="row-actions">
                  {u.id === user.id ? <span className="small-note">Tu cuenta</span> : (
                    <ActionMenu label={`Acciones de ${u.name}`} actions={[
                      { label: "Cambiar rol", onSelect: () => setRoleFor(u) },
                      ...(usesPin(u) ? [{ label: "Cambiar PIN", onSelect: () => setPinFor(u) }] : []),
                      u.active
                        ? { label: "Desactivar cuenta", danger: true, onSelect: () => setDisabling(u) }
                        : { label: "Activar cuenta", onSelect: () => void run(() => mutation(`users/${u.id}`, { active: true }, "PATCH"), `${u.name} puede ingresar otra vez.`) }
                    ]} />
                  )}
                </div>
              </td>
            </tr>
          ))}
          {!paged.total && <tr><td colSpan={4}>{!loaded ? "Cargando usuarios…" : term ? `Nadie coincide con «${query}».` : "No hay usuarios."}</td></tr>}
        </tbody>
      </table></div>
      <Pagination {...paged} onPage={paged.setPage} label="usuarios" />

      <SidePanel open={Boolean(roleFor)} onClose={() => setRoleFor(null)} title={`Rol de ${roleFor?.name ?? ""}`} description="El cambio se aplica en su próximo ingreso o al recargar su panel." modal>
        {roleFor && (
          <form onSubmit={e => {
            e.preventDefault();
            const role = String(new FormData(e.currentTarget).get("role"));
            const target = roleFor;
            void run(async () => { await mutation(`users/${target.id}`, { role }, "PATCH"); setRoleFor(null); }, `${target.name} ahora es ${roleLabel(role).toLocaleLowerCase("es")}.`);
          }}>
            <label>Rol<Select name="role" defaultValue={roleFor.role} options={Object.entries(roleNames).map(([value, label]) => ({ value, label }))} /></label>
            <p className="small-note">Administración ve y cambia todo el sistema, incluida la caja y los permisos: asígnala solo a quien corresponda.</p>
            <div className="order-actions">
              <Button disabled={busy}>Guardar rol</Button>
              <Button type="button" variant="ghost" onClick={() => setRoleFor(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </SidePanel>

      <SidePanel open={Boolean(pinFor)} onClose={() => setPinFor(null)} title={`PIN de ${pinFor?.name ?? ""}`} description="Con el PIN ingresa rápido desde un equipo del local. Al cambiarlo se cierran sus sesiones abiertas." modal>
        {pinFor && (
          <form onSubmit={e => {
            e.preventDefault();
            const pin = String(new FormData(e.currentTarget).get("pin"));
            const target = pinFor;
            void run(async () => { await mutation(`operations/staff/${target.id}/pin`, { pin }); setPinFor(null); }, `PIN de ${target.name} actualizado.`);
          }}>
            <label>PIN de 4 a 6 dígitos<input name="pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="\d{4,6}" minLength={4} maxLength={6} required /></label>
            <div className="order-actions">
              <Button disabled={busy}>Guardar PIN</Button>
              <Button type="button" variant="ghost" onClick={() => setPinFor(null)}>Cancelar</Button>
            </div>
          </form>
        )}
      </SidePanel>

      <ConfirmDialog open={Boolean(disabling)} onClose={() => setDisabling(null)} title={`¿Desactivar la cuenta de ${disabling?.name ?? ""}?`} confirmLabel="Desactivar cuenta" danger busy={busy}
        onConfirm={() => { const target = disabling; if (target) void run(() => mutation(`users/${target.id}`, { active: false }, "PATCH"), `Cuenta de ${target.name} desactivada.`); }}>
        <p>No podrá ingresar al panel ni con contraseña ni con PIN. Su historial se conserva y puedes activarla de nuevo.</p>
      </ConfirmDialog>
    </section>
  );
}

type NewStaff = { name: string; email: string; password: string; role: string };

function NewStaffForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (values: NewStaff) => void; onCancel: () => void }) {
  return (
    <form onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      onSubmit({ name: String(form.get("name")).trim(), email: String(form.get("email")).trim(), password: String(form.get("password")), role: String(form.get("role")) });
    }}>
      <label>Nombre<input name="name" required minLength={2} maxLength={120} autoComplete="off" /></label>
      <label>Correo<input name="email" type="email" required autoComplete="off" /></label>
      <label>Contraseña inicial<input name="password" type="password" required minLength={10} maxLength={100} autoComplete="new-password" /></label>
      <p className="small-note">Al menos 10 caracteres.</p>
      <label>Rol<Select name="role" defaultValue="WAITER" options={staffRoles.map(value => ({ value, label: roleNames[value] }))} /></label>
      <div className="order-actions">
        <Button disabled={busy}>Crear cuenta</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}
