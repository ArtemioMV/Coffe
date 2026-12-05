"use client";
import { FormEvent, useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type User } from "@/lib/client";
import { roleNames } from "@/lib/roles";

export function ProfileView({ user, onUser }: { user: User; onUser: (next: User) => void }) {
  const [name, setName] = useState(user.name);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function saveName(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await mutation<{ user: User }>("auth/me", { name }, "PATCH");
      onUser(result.user);
      setName(result.user.name);
      setMessage("Nombre actualizado.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await mutation<{ user: User }>("auth/me", { currentPassword, newPassword }, "PATCH");
      onUser(result.user);
      setCurrentPassword("");
      setNewPassword("");
      setMessage("Contraseña actualizada. Se cerraron otras sesiones activas.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      {message && <p className="info-banner" role="status">{message}</p>}
      {error && <p className="error-banner" role="alert">{error}</p>}

      <section className="surface">
        <h2>Datos de tu cuenta</h2>
        <p>
          <strong>Correo:</strong> {user.email} · <strong>Rol:</strong> {roleNames[user.role]}
          {user.role === "CUSTOMER" && <> · <strong>Puntos:</strong> {user.points}</>}
        </p>
        <form onSubmit={e => void saveName(e)}>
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
        <form onSubmit={e => void savePassword(e)}>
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
