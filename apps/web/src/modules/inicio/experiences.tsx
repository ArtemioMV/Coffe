import type { HomeContent } from "@restaurant/contracts";

type ExperiencesProps = Pick<HomeContent, "experiencesTitle" | "experiencesIntro" | "experiences">;

/** La experiencia de la casa: solo texto, sin iconos de relleno. El contenido se edita en Gestión → Portada. */
export function Experiences({ experiencesTitle, experiencesIntro, experiences }: ExperiencesProps) {
  if (!experiences.length) return null;
  return (
    <section className="posada-section experience-content" aria-labelledby="experiences-title">
      <div className="section-header">
        <h2 id="experiences-title">{experiencesTitle}</h2>
        {experiencesIntro && <p>{experiencesIntro}</p>}
      </div>
      <div className="experiences-grid">
        {experiences.map(({ title, text }, i) => (
          <article className="experience-card" key={i}>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
