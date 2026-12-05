import Link from "next/link";
import { Button } from "@restaurant/ui";

export default function NotFound() {
  return (
    <div className="page-shell narrow" style={{ textAlign: "center" }}>
      <span className="eyebrow">Nos desviamos del camino</span>
      <h1 style={{ marginBottom: "0.8rem" }}>No encontramos esta página</h1>
      <p style={{ maxWidth: "460px", margin: "0 auto 2rem" }}>
        La dirección no existe o cambió. La mesa sigue servida: vuelve a la carta o al inicio.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", justifyContent: "center" }}>
        <Button asChild className="button-primary">
          <Link href="/carta">Ver la carta</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Ir al inicio</Link>
        </Button>
      </div>
    </div>
  );
}
