"use client";
import { FormEvent, useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type User } from "@/lib/client";
import { roleNames } from "@/lib/roles";
import { useRun } from "@/lib/use-run";

const noReload = () => undefined;

/** «Mi perfil»: nombre visible y contraseña. Resultado y errores en el aviso flotante, como el resto del panel. */
export function ProfileView({ user, onUser }: { user: User; onUser: (next: User) => void }) {
  const [name, setName] = useState(user.name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const { run, busy } = useRun(noReload);

  function saveName(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const result = await mutation<{ user: User }>("auth/me", { name }, "PATCH");
      onUser(result.user);
      setName(result.user.name);
    }, "Nombre actualizado.");
  }

  function savePassword(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const result = await mutation<{ user: User }>("auth/me", { currentPassword, newPassword }, "PATCH");
      onUser(result.user);
      setCurrentPassword("");
      setNewPassword("");
    }, "Contraseña actualizada. Se cerraron otras sesiones activas.");
  }

  return (
    <div className="narrow">
      <section className="surface">
        <h2>Datos de tu cuenta</h2>
        <p>
          <strong>Correo:</strong> {user.email} · <strong>Rol:</strong> {roleNames[user.role]}
          {user.role === "CUSTOMER" && <> · <strong>Puntos:</strong> {user.points}</>}
        </p>
        <form onSubmit={saveName}>
          <label>
            Nombre visible
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              minLength={2}
              maxLength={120}
              required
              disabled={busy}
            />
          </label>
          <Button type="submit" disabled={busy || name.trim() === user.name}>
            Guardar nombre
          </Button>
        </form>
      </section>

      <section className="surface">
        <h2>Cambiar contraseña</h2>
        <form onSubmit={savePassword}>
          <label>
            Contraseña actual
            <input
              type="password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              disabled={busy}
            />
          </label>
          <label>
            Nueva contraseña (mínimo 10 caracteres)
            <input
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={10}
              maxLength={100}
              required
              disabled={busy}
            />
          </label>
          <Button type="submit" variant="outline" disabled={busy || !currentPassword || newPassword.length < 10}>
            Actualizar contraseña
          </Button>
        </form>
      </section>
    </div>
  );
}
