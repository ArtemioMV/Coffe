"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export type SocialItem = {
  id: string;
  network: "Instagram" | "Facebook" | "TikTok";
  title: string;
  href: string;
  src: string;
};

export function SocialCarousel({ items }: { items: SocialItem[] }) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(3);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    function updateVisible() {
      const width = window.innerWidth;
      if (width < 760) setVisible(1);
      else if (width < 1100) setVisible(2);
      else setVisible(3);
    }
    updateVisible();
    window.addEventListener("resize", updateVisible);
    return () => window.removeEventListener("resize", updateVisible);
  }, []);

  if (!items.length) return null;

  const maxIndex = Math.max(0, items.length - visible);
  const clampedIndex = Math.min(index, maxIndex);

  function prev() {
    setIndex(i => Math.max(0, i - 1));
  }

  function next() {
    setIndex(i => Math.min(maxIndex, i + 1));
  }

  function handleTouchStart(e: TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
  }

  function handleTouchEnd(e: TouchEvent) {
    if (touchStartX.current === null) return;
    const diff = e.changedTouches[0].clientX - touchStartX.current;
    if (diff > 45) prev();
    else if (diff < -45) next();
    touchStartX.current = null;
  }

  const showControls = items.length > visible;

  return (
    <div
      className="social-carousel-wrap"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      aria-roledescription="carousel"
      aria-label="Publicaciones destacadas en redes sociales"
    >
      {showControls && (
        <div className="social-carousel-controls-top" aria-hidden="true">
          <button
            type="button"
            className="social-nav-btn"
            onClick={prev}
            disabled={clampedIndex === 0}
            aria-label="Publicación anterior"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="social-nav-btn"
            onClick={next}
            disabled={clampedIndex >= maxIndex}
            aria-label="Publicación siguiente"
          >
            <ChevronRight size={20} />
          </button>
        </div>
      )}

      <div className="social-carousel-viewport">
        <div
          className="social-carousel-track"
          style={{
            transform: `translateX(-${clampedIndex * (100 / visible)}%)`
          }}
        >
          {items.map(item => (
            <div
              key={item.id}
              className="social-carousel-slide"
              style={{ flex: `0 0 ${100 / visible}%` }}
            >
              <article className="social-preview">
                <iframe
                  className="social-frame"
                  title={item.title}
                  src={item.src}
                  loading="lazy"
                  scrolling="no"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              </article>
            </div>
          ))}
        </div>
      </div>

      {showControls && (
        <div className="social-carousel-dots" role="tablist" aria-label="Selector de publicaciones">
          {Array.from({ length: maxIndex + 1 }, (_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === clampedIndex}
              aria-label={`Ver grupo de publicaciones ${i + 1}`}
              className={`social-dot ${i === clampedIndex ? "active" : ""}`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
