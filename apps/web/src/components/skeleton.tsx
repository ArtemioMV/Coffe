export function SkeletonCards({ count = 4, label = "Cargando…" }: { count?: number; label?: string }) {
  return (
    <div className="skeleton-grid" role="status" aria-label={label}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton-card" aria-hidden="true">
          <span className="skeleton-bar is-title" />
          <span className="skeleton-bar is-line" />
          <span className="skeleton-bar is-short" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonLines({ lines = 3, label = "Cargando…" }: { lines?: number; label?: string }) {
  return (
    <div className="surface skeleton-stack" role="status" aria-label={label}>
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className={`skeleton-bar ${i === 0 ? "is-title" : i === lines - 1 ? "is-short" : "is-line"}`} aria-hidden="true" />
      ))}
    </div>
  );
}
