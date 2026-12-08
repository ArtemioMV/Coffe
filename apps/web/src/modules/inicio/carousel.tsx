"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Slide } from "./slides";

const INTERVAL_MS = 6500;
const PHRASE_MS = 3400;

/** Papel escrito (comanda o nota) en vez de un icono dentro de un círculo. */
function SlideNote({ note }: { note: NonNullable<Slide["note"]> }) {
  return (
    <figure className={`carousel-note note-${note.kind}`} aria-hidden="true">
      <figcaption>{note.title}</figcaption>
      <ul>
        {note.lines.map(line => <li key={line}>{line}</li>)}
      </ul>
      {note.sign && <p className="note-sign">{note.sign}</p>}
    </figure>
  );
}

const livePhrases = [
  "Cocina tradicional preparada al momento",
  "Sabores de Cajamarca para compartir en familia",
  "Pide fácil desde tu mesa con código QR",
];

export function Carousel({ slides }: { slides: Slide[] }) {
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setPhraseIdx(p => (p + 1) % livePhrases.length), PHRASE_MS);
    return () => clearInterval(timer);
  }, []);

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
          const isPhoto = Boolean(slide.image && !slide.image.src.startsWith("/brand/"));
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
              {isPhoto && slide.image && (
                <div className="carousel-bg-media" aria-hidden="true">
                  <Image
                    src={slide.image.src}
                    alt=""
                    fill
                    sizes="100vw"
                    priority={i === 0}
                  />
                </div>
              )}

              <div className="carousel-copy" key={active ? `active-${slide.id}` : slide.id}>
                <span className="carousel-eyebrow">{slide.eyebrow}</span>
                <Heading className="carousel-title">{slide.title}</Heading>
                <p className="carousel-lead">{slide.text}</p>
                {i === 0 && (
                  // Todas las frases ocupan la misma celda: la altura la fija la más larga y el cambio no mueve nada.
                  <div className="carousel-phrase-slot" aria-live="off">
                    {livePhrases.map((phrase, p) => (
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

              {!isPhoto && slide.image && (
                <div className="carousel-art has-image is-emblem">
                  <Image
                    src={slide.image.src}
                    alt={slide.image.alt}
                    width={720}
                    height={720}
                    sizes="(max-width: 760px) 52vw, 350px"
                    priority={i === 0}
                  />
                </div>
              )}
              {!isPhoto && !slide.image && slide.note && <SlideNote note={slide.note} />}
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
