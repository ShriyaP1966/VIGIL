/**
 * Theme-aware colours for places Tailwind classes cannot reach (SVG strokes, React Flow styles, inline styles).
 * They resolve through the CSS variables in src/index.css, so they follow the light / dark theme with no re-render.
 */
export function cssVar(token: string, alpha?: number): string {
  return alpha == null ? `rgb(var(--vg-${token}))` : `rgb(var(--vg-${token}) / ${alpha})`;
}
