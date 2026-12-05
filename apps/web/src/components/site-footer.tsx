import Image from "next/image";
import Link from "next/link";
import { brandAssets, brandName } from "@/lib/brand";
import { business } from "@/lib/env";
import { restaurantLocality } from "@/modules/inicio/location";
import { FooterBusiness } from "./footer-business";

export function SiteFooter() {
  // Solo datos configurados en .env (BUSINESS_*): nada se inventa en el pie.
  const { name, ruc, address } = business();
  return (
    <footer className="site-footer">
      <div className="posada-weave" aria-hidden="true" />
      <div className="footer-grid">
        <div className="footer-brand">
          <div>
            <Image src={brandAssets.horizontalInverse.src} width={288} height={96} alt={brandName} sizes="(max-width: 760px) 260px, 288px" />
            <p>Restaurante campestre de cocina cajamarquina.</p>
            <p className="footer-place"><FooterBusiness fallback={{ name: name || brandName, ruc, address: address || restaurantLocality }} field="address" /></p>
          </div>
        </div>

        <nav aria-label="Nuestra casa" className="footer-links">
          <h2>Nuestra casa</h2>
          <Link href="/carta">Carta</Link>
          <Link href="/#como-pedir">Cómo pedir desde la mesa</Link>
          <Link href="/sugerencias">Sugerencias y valoraciones</Link>
        </nav>

        <nav aria-label="Atención al consumidor" className="footer-links">
          <h2>Atención al consumidor</h2>
          <Link href="/libro-de-reclamaciones" className="site-text-link">Libro de Reclamaciones</Link>
        </nav>
      </div>
      <div className="footer-legal">
        <small>© {new Date().getFullYear()} <FooterBusiness fallback={{ name: name || brandName, ruc, address }} field="name" /></small>
        <div className="footer-legal-right">
          <small><FooterBusiness fallback={{ name, ruc, address }} field="ruc" /></small>
          <Link href="/panel" className="hidden-panel-link" aria-label="Mi cuenta" title="Acceso">·</Link>
        </div>
      </div>
    </footer>
  );
}
