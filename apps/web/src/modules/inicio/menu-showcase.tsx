import Link from "next/link";
import { connection } from "next/server";
import { money } from "@restaurant/contracts";
import { menu } from "@/modules/catalogo/service";

type ShowcaseProduct = {
  id: string;
  name: string;
  description: string;
  price: string;
  available: boolean;
  station: string;
};

type ShowcaseCategory = {
  id: string;
  name: string;
  products: ShowcaseProduct[];
};

/** Muestra editorial en portada con categorías y platos reales de la base de datos. */
export async function MenuShowcase() {
  await connection();
  const categories = (await menu().catch(() => [])) as ShowcaseCategory[];
  const featured = categories
    .map(cat => ({ ...cat, products: cat.products.filter(p => p.available).slice(0, 4) }))
    .filter(cat => cat.products.length > 0)
    .slice(0, 4);

  if (!featured.length) return null;

  return (
    <section className="posada-section menu-showcase-section" aria-labelledby="menu-showcase-title">
      <div className="menu-showcase-layout">
        <div className="menu-showcase-intro">
          <span className="eyebrow">Nuestra cocina</span>
          <h2 id="menu-showcase-title">Sabores de nuestra carta</h2>
          <p>
            Cada plato se prepara al momento con recetas tradicionales cajamarquinas,
            pensadas para compartir en mesa sin apuros.
          </p>
          <Link className="menu-showcase-cta" href="/carta">
            Ver toda la carta
          </Link>
        </div>

        <div className="menu-showcase-grid">
          {featured.map((category, idx) => (
            <article key={category.id} className={`menu-showcase-card accent-${idx % 4}`}>
              <header className="menu-showcase-card-head">
                <h3>{category.name}</h3>
              </header>
              <ul className="menu-showcase-list">
                {category.products.map(product => (
                  <li key={product.id}>
                    <div className="menu-dish-line">
                      <span className="menu-dish-name">{product.name}</span>
                      <span className="menu-dish-dots" aria-hidden="true" />
                      <strong className="menu-dish-price">{money(product.price)}</strong>
                    </div>
                    {product.description && <p className="menu-dish-desc">{product.description}</p>}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
