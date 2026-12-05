"use client";
import { useEffect } from "react";

/** Revela suavemente cada .posada-section al entrar en pantalla (progresivo y respeta reduced-motion). */
export function ScrollReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;
    const sections = Array.from(document.querySelectorAll<HTMLElement>(".posada-section"));
    const pending: HTMLElement[] = [];

    for (const el of sections) {
      const rect = el.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.92) {
        el.classList.add("reveal-pending");
        pending.push(el);
      }
    }
    if (!pending.length) return;

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("reveal-visible");
            entry.target.classList.remove("reveal-pending");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -32px 0px" }
    );

    pending.forEach(el => observer.observe(el));
    return () => {
      observer.disconnect();
      pending.forEach(el => el.classList.remove("reveal-pending"));
    };
  }, []);

  return null;
}
