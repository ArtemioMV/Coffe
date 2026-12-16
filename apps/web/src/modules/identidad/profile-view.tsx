"use client";
import { FormEvent, useState } from "react";
import { Button } from "@restaurant/ui";
import { mutation, type Run, type User } from "@/lib/client";
import { roleNames } from "@/lib/roles";
import { useRun } from "@/lib/use-run";
import { PanelButton } from "@/components/side-panel";

const noReload = () => undefined;

/**
 * «Mi perfil»: resumen de la cuenta; el nombre y la contraseña se cambian en ventanas flotantes (formularios cortos),
 * igual que el resto del panel. Resultado y errores en el aviso flotante.
 */
export function ProfileView({ user, onUser }: { user: User; onUser: (next: User) => void }) {
  const { run, busy } = useRun(noReload);
  return (
    <div className="narrow">
      <section className="surface" aria-labelledby="perfil-titulo">
        <div className="table-head">
          <h2 id="perfil-titulo">Datos de tu cuenta</h2>
          <div className="order-actions">
            <PanelButton label="Cambiar nombre" title="Cambiar nombre visible" modal>
              {close => <NameForm user={user} onUser={onUser} run={run} busy={busy} close={close} />}
            </PanelButton>
            <PanelButton label="Cambiar contraseña" title="Cambiar contraseña" description="Al cambiarla se cierran tus otras sesiones abiertas." modal>
              {close => <PasswordForm onUser={onUser} run={run} busy={busy} close={close} />}
            </PanelButton>
          </div>
        </div>
        <dl className="settings-summary">
          <div><dt>Nombre</dt><dd>{user.name}</dd></div>
          <div><dt>Correo</dt><dd>{user.email}</dd></div>
          <div><dt>Rol</dt><dd>{roleNames[user.role]}</dd></div>
          {user.role === "CUSTOMER" && <div><dt>Puntos</dt><dd>{user.points}</dd></div>}
        </dl>
      </section>
    </div>
  );
}

function NameForm({ user, onUser, run, busy, close }: { user: User; onUser: (next: User) => void; run: Run; busy: boolean; close: () => void }) {
  const [name, setName] = useState(user.name);
  function save(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const result = await mutation<{ user: User }>("auth/me", { name }, "PATCH");
      onUser(result.user);
      close();
    }, "Nombre actualizado.");
  }
  return (
    <form onSubmit={save}>
      <label>Nombre visible<input value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={120} required disabled={busy} /></label>
      <div className="order-actions">
        <Button className="button-primary" disabled={busy || name.trim() === user.name}>Guardar nombre</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}

function PasswordForm({ onUser, run, busy, close }: { onUser: (next: User) => void; run: Run; busy: boolean; close: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  function save(e: FormEvent) {
    e.preventDefault();
    // Si la contraseña actual es incorrecta, la ventana sigue abierta con lo escrito y el error sale en el aviso.
    void run(async () => {
      const result = await mutation<{ user: User }>("auth/me", { currentPassword, newPassword }, "PATCH");
      onUser(result.user);
      close();
    }, "Contraseña actualizada. Se cerraron otras sesiones activas.");
  }
  return (
    <form onSubmit={save}>
      <label>Contraseña actual<input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" required disabled={busy} /></label>
      <label>Nueva contraseña (mínimo 10 caracteres)<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" minLength={10} maxLength={100} required disabled={busy} /></label>
      <div className="order-actions">
        <Button className="button-primary" disabled={busy || !currentPassword || newPassword.length < 10}>Actualizar contraseña</Button>
        <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
      </div>
    </form>
  );
}
