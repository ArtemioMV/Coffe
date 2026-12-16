"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, X } from "lucide-react";
import { api, mutation, SESSION_EVENT, type User } from "@/lib/client";
import { dismissAllToasts, toast } from "@/components/toast";

type NavUser = Pick<User, "name" | "role">;

const panelLabel: Record<NavUser["role"], string> = {
  ADMIN: "Administración",
  SUPERVISOR: "Supervisión",
  WAITER: "Mis mesas",
  KITCHEN: "Cocina",
  CASHIER: "Caja",
  CUSTOMER: "Mis pedidos",
};

/** Navegación pública. Sin icono ni botón de inicio de sesión visible para visitantes. */
export function SiteNav() {
  const [user, setUser] = useState<NavUser | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const close = () => setOpen(false);
  const current = (href: string) => (pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined);

  useEffect(() => {
    let active = true;
    const load = () =>
      api<{ user: User | null }>("auth/me")
        .then(r => active && setUser(r.user))
        .catch(() => active && setUser(null));
    load();
    window.addEventListener(SESSION_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(SESSION_EVENT, load);
    };
  }, [pathname]);

  async function logout() {
    setLeaving(true);
    try {
      await mutation("auth/logout", {});
      dismissAllToasts();
      setUser(null);
      close();
      window.dispatchEvent(new Event(SESSION_EVENT));
      router.push("/");
      toast("Sesión cerrada.");
    } catch (error) {
      toast((error as Error).message, "error");
    } finally {
      setLeaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="menu-principal"
        aria-label={open ? "Cerrar menú" : "Abrir menú"}
        onClick={() => setOpen(v => !v)}
      >
        {open ? <X aria-hidden /> : <Menu aria-hidden />}
      </button>

      <nav id="menu-principal" aria-label="Navegación principal" className={open ? "site-nav open" : "site-nav"}>
        <Link href="/carta" aria-current={current("/carta")} onClick={close}>Carta</Link>
        <Link href="/#ubicanos" onClick={close}>Cómo llegar</Link>
        <Link href="/sugerencias" aria-current={current("/sugerencias")} onClick={close}>Sugerencias</Link>

        {user && (
          <>
            <Link href="/panel" aria-current={current("/panel")} onClick={close}>{panelLabel[user.role]}</Link>
            {/* El nombre solo si aporta algo: una cuenta llamada «Caja» no repite «Caja». */}
            {user.name.split(" ")[0] !== panelLabel[user.role] && (
              <span className="nav-user" title={user.name}>{user.name.split(" ")[0]}</span>
            )}
            <button type="button" className="nav-logout" onClick={() => void logout()} disabled={leaving}>Salir</button>
          </>
        )}
      </nav>
    </>
  );
}
