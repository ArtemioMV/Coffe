"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@restaurant/ui";
import { mutation, User } from "@/lib/client";
import { brandLogo } from "@/lib/brand";
import { toast } from "@/components/toast";

export function Access({ onUser, initialError }: { onUser: (user: User) => void; initialError: string }) {
  const [registering, setRegistering] = useState(false);
  const [usingPin, setUsingPin] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = Object.fromEntries(new FormData(e.currentTarget));
    try {
      onUser((await mutation<{ user: User }>(registering ? "auth/register" : usingPin ? "auth/pin" : "auth/login", form)).user);
      if (registering) toast("Tu cuenta fue creada.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-shell narrow">
      <div className="page-heading access-heading">
        <Image src={brandLogo} width={156} height={156} alt="" className="access-logo" sizes="156px" />
        <span className="eyebrow">BIENVENIDO A CASA · LA POSADA CAJAMARQUINA</span>
        <h1>{registering ? "Crea tu cuenta" : "Tu espacio en la mesa"}</h1>
        <p>Consulta tus pedidos o ingresa a tu estación de trabajo (Mozo, Cocina, Barra, Caja).</p>
      </div>

      <section className="surface access-card">
        <div className="posada-weave qr-textil-top" aria-hidden="true" />
        <form onSubmit={submit}>
          {error && <p role="alert" className="error-banner">{error}</p>}

          {registering && (
            <label>
              Nombre
              <input name="name" required minLength={2} maxLength={120} autoComplete="name" placeholder="Tu nombre completo" />
            </label>
          )}

          <label>
            Correo
            <input name="email" required type="email" autoComplete="email" placeholder="ejemplo@restaurante.test" />
          </label>

          <label>
            {usingPin && !registering ? "PIN" : "Contraseña"}
            <input
              name={usingPin && !registering ? "pin" : "password"}
              required
              minLength={usingPin && !registering ? 4 : 10}
              maxLength={usingPin && !registering ? 6 : 100}
              type="password"
              autoComplete={registering ? "new-password" : "current-password"}
              placeholder={usingPin && !registering ? "4 a 6 dígitos" : "Mínimo 10 caracteres"}
            />
          </label>

          <Button className="full-width button-primary" disabled={busy}>
            {busy ? "Un momento…" : registering ? "Crear cuenta" : "Ingresar"}
          </Button>
        </form>

        <div className="access-footer">
          {!registering && <Button variant="ghost" onClick={() => setUsingPin(v => !v)}>{usingPin ? "Ingresar con contraseña" : "Ingresar con PIN"}</Button>}
          <Button variant="ghost" onClick={() => setRegistering(v => !v)}>
            {registering ? "Ya tengo cuenta" : "Quiero registrarme"}
          </Button>
          <Link href="/recuperar" className="text-link">
            Recuperar contraseña
          </Link>
        </div>
      </section>
    </div>
  );
}
