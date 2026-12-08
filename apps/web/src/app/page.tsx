import Link from "next/link";
import { Suspense } from "react";
import { Carousel } from "@/modules/inicio/carousel";
import { Experiences } from "@/modules/inicio/experiences";
import { MenuShowcase } from "@/modules/inicio/menu-showcase";
import { Reviews } from "@/modules/inicio/reviews";
import { restaurantDirectionsUrl, restaurantLocality, restaurantMapEmbedUrl, restaurantMapsUrl, restaurantWazeUrl } from "@/modules/inicio/location";
import { SocialSection } from "@/modules/social/social-section";
import { homeContent } from "@/modules/inicio/home-content";
import { methodLabel } from "@/modules/caja/labels";
import { brandLogo, brandName } from "@/lib/brand";
import { origin } from "@/lib/env";
import { publicMetadata } from "@/lib/seo";
import { configuredBusiness } from "@/modules/configuracion/service";

export const generateMetadata = () => publicMetadata("/");

async function RestaurantLocation() {
  const business = await configuredBusiness().catch(() => null);
  const address = business?.address.trim();
  const url = new URL("/", origin());
  const website = { "@type": "WebSite", "@id": `${url}#sitio`, name: brandName, url: url.href, inLanguage: "es-PE" };
  const restaurant = address && {
    "@type": "Restaurant", "@id": `${url}#restaurante`, name: brandName, url: url.href,
    logo: new URL(brandLogo, url).href, menu: new URL("/carta", url).href, sameAs: [restaurantMapsUrl],
    address: { "@type": "PostalAddress", streetAddress: address, addressLocality: restaurantLocality.split(",")[0], addressCountry: "PE" }
  };
  const graph = { "@context": "https://schema.org", "@graph": restaurant ? [website, restaurant] : [website] };
  return <div>
    <strong>{brandName}</strong>
    <p>{restaurantLocality}</p>
    {address && <p>{address}</p>}
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }} />
  </div>;
}

export default async function Home() {
  // Se lee antes de pintar (sin Suspense): el carrusel ocupa la parte de arriba y llegar después la movería.
  const home = await homeContent();
  return (
    <>
      <Carousel slides={home.slides} phrases={home.phrases} />

      {/* Sin Suspense: si llegaba por streaming, empujaba ~430 px todo lo de abajo (salto de diseño visible). */}
      <MenuShowcase />

      <Experiences experiencesTitle={home.experiencesTitle} experiencesIntro={home.experiencesIntro} experiences={home.experiences} />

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
            <Suspense fallback={<p>{restaurantLocality}</p>}><RestaurantLocation /></Suspense>
            {home.hours.length > 0 && (
              <div className="map-facts">
                <h3>Horario de atención</h3>
                <ul>{home.hours.map((line, i) => <li key={i}>{line}</li>)}</ul>
              </div>
            )}
            {home.paymentMethods.length > 0 && (
              <div className="map-facts">
                <h3>Medios de pago</h3>
                <p>{home.paymentMethods.map(methodLabel).join(" · ")}</p>
              </div>
            )}
            {home.mapNote && <p className="map-note">{home.mapNote}</p>}
            <div className="map-directions">
              <a className="site-text-link" href={restaurantDirectionsUrl}>Cómo llegar con Google Maps</a>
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
