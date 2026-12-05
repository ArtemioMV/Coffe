import Link from "next/link";
import { Suspense } from "react";
import { Carousel } from "@/modules/inicio/carousel";
import { Experiences } from "@/modules/inicio/experiences";
import { MenuShowcase } from "@/modules/inicio/menu-showcase";
import { Reviews } from "@/modules/inicio/reviews";
import { restaurantLocality, restaurantMapEmbedUrl, restaurantWazeUrl } from "@/modules/inicio/location";
import { SocialSection } from "@/modules/social/social-section";
import { slides } from "@/modules/inicio/slides";
import { brandName } from "@/lib/brand";
import { ScrollReveal } from "@/components/scroll-reveal";

export default function Home() {
  return (
    <>
      <ScrollReveal />
      <Carousel slides={slides} />

      <Suspense fallback={null}><MenuShowcase /></Suspense>

      <Experiences />

      <section id="como-pedir" className="posada-section steps-section">
        <div className="section-header">
          <h2>Pide desde tu mesa en tres pasos</h2>
        </div>

        <ol className="steps-flow">
          <li className="step-item step-carmine">
            <h3>Escanea el código QR</h3>
            <p>Usa la cámara de tu teléfono sobre el código de tu mesa.</p>
          </li>
          <li className="step-item step-green">
            <h3>Arma tu pedido</h3>
            <p>Elige tus platos, añade indicaciones («sin ají», «bien cocido») y envíalo.</p>
          </li>
          <li className="step-item step-teal">
            <h3>Lo preparamos al momento</h3>
            <p>Tu mozo confirma la orden y la cocina empieza de inmediato.</p>
          </li>
        </ol>

        <div className="steps-cta">
          <Link className="site-text-link" href="/carta">Ver la carta completa</Link>
        </div>
      </section>

      <Reviews />

      <section id="ubicanos" className="posada-section map-section">
        <div className="section-header">
          <h2>Ubícanos</h2>
        </div>

        <div className="map-layout">
          <div className="map-info">
            <div>
              <strong>{brandName}</strong>
              <p>{restaurantLocality}</p>
            </div>
            <p className="map-note">Te esperamos para compartir nuestra cocina tradicional en un ambiente campestre.</p>
            <div className="map-directions">
              <a className="site-text-link" href={restaurantWazeUrl}>Cómo llegar con Waze</a>
            </div>
          </div>

          <div className="map-frame-wrap">
            <iframe
              title={`Ubicación de ${brandName} en Google Maps`}
              src={restaurantMapEmbedUrl}
              allowFullScreen={false}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      </section>

      <Suspense fallback={null}><SocialSection /></Suspense>
    </>
  );
}
