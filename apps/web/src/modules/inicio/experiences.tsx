// La experiencia de la casa: solo texto y color, sin iconos de relleno.
const experiences = [
  { accent: "carmine", title: "Cocina a leña y carbón", text: "Los sabores de la cocina cajamarquina de siempre, como se hacen en casa." },
  { accent: "green", title: "Sabores del valle", text: "El quesillo, las papas y las hierbas que no faltan en nuestra mesa." },
  { accent: "gold", title: "Ambiente campestre", text: "Una pausa para compartir en familia y con amigos, sin apuro." },
  { accent: "teal", title: "Atención con cariño", text: "La calidez de una mesa servida en casa." }
] as const;

export function Experiences() {
  return (
    <section className="posada-section experience-content" aria-labelledby="experiences-title">
      <div className="section-header">
        <h2 id="experiences-title">La experiencia de La Posada</h2>
        <p>Lo que no cabe en la carta.</p>
      </div>
      <div className="experiences-grid">
        {experiences.map(({ accent, title, text }) => (
          <article className={`experience-card exp-${accent}`} key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
