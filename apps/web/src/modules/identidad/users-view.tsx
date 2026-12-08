"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, type Run, type User } from "@/lib/client";
import { Pagination, usePaged } from "@/components/pagination";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SidePanel } from "@/components/side-panel";
import { Select } from "@/components/select";
import { roleNames } from "@/lib/roles";

type Person = User & { active: boolean };

export function UsersView({ run, refresh, busy, user }: { run: Run; refresh: number; busy: boolean; user: User }) {
  const [users, setUsers] = useState<Person[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  // Cambiar el rol o desactivar a alguien se confirma: antes el rol cambiaba con solo mover el selector.
  const [roleFor, setRoleFor] = useState<Person | null>(null);
  const [disabling, setDisabling] = useState<Person | null>(null);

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
        <label className="search-field table-search">
          <Search aria-hidden />
          <span className="sr-only">Buscar por nombre o correo</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar nombre o correo" />
        </label>
      </div>
      <p className="small-note">Para dar de alta a alguien del personal usa Gestión del restaurante → Configuración y personal. Aquí cambias su función o lo desactivas.</p>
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

      <ConfirmDialog open={Boolean(disabling)} onClose={() => setDisabling(null)} title={`¿Desactivar la cuenta de ${disabling?.name ?? ""}?`} confirmLabel="Desactivar cuenta" danger busy={busy}
        onConfirm={() => { const target = disabling; if (target) void run(() => mutation(`users/${target.id}`, { active: false }, "PATCH"), `Cuenta de ${target.name} desactivada.`); }}>
        <p>No podrá ingresar al panel ni con contraseña ni con PIN. Su historial se conserva y puedes activarla de nuevo.</p>
      </ConfirmDialog>
    </section>
  );
}
