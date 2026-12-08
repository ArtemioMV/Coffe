"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { HomeSlide } from "./home-content";

const INTERVAL_MS = 6500;
const PHRASE_MS = 3400;

type Note = Extract<HomeSlide["visual"], { kind: "note" }>;

/** Papel escrito (comanda o nota) en vez de un icono dentro de un círculo. */
function SlideNote({ note }: { note: Note }) {
  return (
    <figure className={`carousel-note note-${note.style}`} aria-hidden="true">
      <figcaption>{note.title}</figcaption>
      <ul>
        {note.lines.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
      {note.sign && <p className="note-sign">{note.sign}</p>}
    </figure>
  );
}

/** Diapositivas y frases vienen de la portada editable (Gestión → Portada). */
export function Carousel({ slides, phrases }: { slides: HomeSlide[]; phrases: string[] }) {
  const [index, setIndex] = useState(0);
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [hovered, setHovered] = useState(false);
  const count = slides.length;

  useEffect(() => {
    if (hovered || count < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setIndex(i => (i + 1) % count), INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [index, hovered, count]);

  useEffect(() => {
    if (phrases.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setPhraseIdx(p => (p + 1) % phrases.length), PHRASE_MS);
    return () => clearInterval(timer);
  }, [phrases.length]);

  return (
    <section
      className="carousel"
      aria-roledescription="carrusel"
      aria-label="Presentación"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onKeyDown={e => {
        if (count < 2) return;
        if (e.key === "ArrowRight") setIndex(i => (i + 1) % count);
        else if (e.key === "ArrowLeft") setIndex(i => (i - 1 + count) % count);
      }}
    >
      <div className="carousel-track" style={{ transform: `translateX(-${index * 100}%)` }}>
        {slides.map((slide, i) => {
          const Heading = i === 0 ? "h1" : "h2";
          const { visual } = slide;
          const isPhoto = visual.kind === "image" && visual.photo;
          const active = i === index;
          return (
            <article
              key={slide.id}
              className={`carousel-slide tone-${slide.tone} ${isPhoto ? "has-bg-photo" : ""} ${active ? "is-active" : ""}`}
              aria-roledescription="diapositiva"
              aria-label={`${i + 1} de ${count}: ${slide.title}`}
              aria-hidden={!active}
              inert={!active}
            >
              {visual.kind === "image" && visual.photo && (
                // Foto de un plato de la carta: puede venir de la base o de una dirección HTTPS, como en la carta.
                <div className="carousel-bg-media" aria-hidden="true">
                  <img src={visual.src} alt="" loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "auto"} />
                </div>
              )}

              <div className="carousel-copy" key={active ? `active-${slide.id}` : slide.id}>
                <span className="carousel-eyebrow">{slide.eyebrow}</span>
                <Heading className="carousel-title">{slide.title}</Heading>
                <p className="carousel-lead">{slide.text}</p>
                {i === 0 && phrases.length > 0 && (
                  // Todas las frases ocupan la misma celda: la altura la fija la más larga y el cambio no mueve nada.
                  <div className="carousel-phrase-slot" aria-live="off">
                    {phrases.map((phrase, p) => (
                      <span key={p === phraseIdx ? `on-${phraseIdx}` : p} className={`carousel-rotating-phrase${p === phraseIdx ? " is-current" : ""}`} aria-hidden={p !== phraseIdx}>
                        {phrase}
                      </span>
                    ))}
                  </div>
                )}
                <div className="carousel-actions">
                  <Link className="site-text-link" href={slide.action.href}>{slide.action.label}</Link>
                  {slide.secondary && (
                    <Link className="site-text-link" href={slide.secondary.href}>{slide.secondary.label}</Link>
                  )}
                </div>
              </div>

              {visual.kind === "image" && !visual.photo && (
                <div className="carousel-art has-image is-emblem">
                  <Image
                    src={visual.src}
                    alt={visual.alt}
                    width={720}
                    height={720}
                    sizes="(max-width: 760px) 52vw, 350px"
                    priority={i === 0}
                  />
                </div>
              )}
              {visual.kind === "note" && <SlideNote note={visual} />}
            </article>
          );
        })}
      </div>

      {count > 1 && (
        <>
          <div className="carousel-dots" role="group" aria-label="Diapositivas">
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Ir a la diapositiva ${i + 1}: ${slide.title}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
          <div className={`carousel-progress ${hovered ? "is-paused" : ""}`} aria-hidden="true">
            <span key={index} />
          </div>
        </>
      )}
    </section>
  );
}
