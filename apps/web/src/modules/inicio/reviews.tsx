import Link from "next/link";
import { googleReviewsEnabled } from "./google-reviews";
import { GoogleReviewsPanel } from "./google-reviews-panel";
import { featuredReviewUrl } from "./location";

export function Reviews() {
  const enabled = googleReviewsEnabled();
  if (!enabled) {
    return (
      <div className="sr-only">
        <a href={featuredReviewUrl}>Ver reseña compartida en Google Maps</a>
      </div>
    );
  }

  return (
    <section className="posada-section reviews-section" aria-labelledby="reviews-title">
      <div className="section-header">
        <h2 id="reviews-title">Opiniones de nuestros clientes</h2>
      </div>
      <a className="sr-only" href={featuredReviewUrl}>Ver reseña compartida en Google Maps</a>
      <GoogleReviewsPanel />
      <div className="reviews-empty">
        <Link className="review-link" href="/sugerencias">Comparte tu experiencia</Link>
      </div>
    </section>
  );
}
