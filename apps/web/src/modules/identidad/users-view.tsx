"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@restaurant/ui";
import { api, mutation, User } from "@/lib/client";
import { Pagination, usePaged } from "@/components/pagination";
import { roleNames } from "@/lib/roles";

type Run = (task: () => Promise<unknown>) => Promise<void>;

export function UsersView({
  run,
  refresh,
  busy,
  user
}: {
  run: Run;
  refresh: number;
  busy: boolean;
  user: User;
}) {
  const [users, setUsers] = useState<(User & { active: boolean })[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    api<{ users: typeof users }>("users").then(r => setUsers(r.users)).catch(e => setError(e.message));
  }, [refresh]);

  const term = query.trim().toLocaleLowerCase("es");
  const paged = usePaged(users.filter(u => !term || `${u.name} ${u.email}`.toLocaleLowerCase("es").includes(term)), 10);

  return (
    <section className="surface table-scroll" aria-labelledby="usuarios-titulo">
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="table-head">
        <h2 id="usuarios-titulo">Usuarios y permisos</h2>
        <label className="search-field table-search">
          <Search aria-hidden />
          <span className="sr-only">Buscar por nombre o correo</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar nombre o correo" />
        </label>
      </div>
      <p className="small-note">Para dar de alta a alguien del personal usa Gestión del restaurante → Configuración y personal. Aquí cambias su función o lo desactivas.</p>
      <table>
        <caption className="sr-only">Usuarios y permisos</caption>
        <thead><tr><th>Persona</th><th>Rol</th><th>Estado</th></tr></thead>
        <tbody>
          {paged.pageItems.map(u => (
            <tr key={u.id}>
              <td><strong>{u.name}</strong><small>{u.email}</small></td>
              <td>
                <label className="user-role-label">
                  <span className="sr-only">Rol de {u.name}</span>
                  <select value={u.role} disabled={u.id === user.id || busy} onChange={e => void run(() => mutation(`users/${u.id}`, { role: e.target.value }, "PATCH"))}>
                    {Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </td>
              <td>
                <Button variant="ghost" disabled={u.id === user.id || busy} onClick={() => void run(() => mutation(`users/${u.id}`, { active: !u.active }, "PATCH"))}>
                  {u.active ? "Desactivar" : "Activar"}
                </Button>
              </td>
            </tr>
          ))}
          {!paged.total && <tr><td colSpan={3}>{term ? `Nadie coincide con «${query}».` : "No hay usuarios."}</td></tr>}
        </tbody>
      </table>
      <Pagination {...paged} onPage={paged.setPage} label="usuarios" />
    </section>
  );
}
