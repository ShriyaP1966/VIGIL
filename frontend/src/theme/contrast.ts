/** WCAG 2.x contrast maths and a parser for the theme tokens in src/index.css (pure, unit-tested). */

export type RGB = [number, number, number];
export type TokenSet = Record<string, RGB>;

/** Reads every `--vg-name: R G B;` declaration inside the first block that starts with `selector {`. */
export function parseTokenBlock(css: string, selector: string): TokenSet {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const end = css.indexOf('}', start);
  const body = css.slice(start, end);
  const out: TokenSet = {};
  for (const m of body.matchAll(/--vg-([a-z0-9-]+):\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*;/g)) {
    out[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return out;
}

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

export function luminance([r, g, b]: RGB): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` painted with `alpha` over an opaque `bottom` (what bg-accent-primary/10 looks like on a card). */
export function over(top: RGB, alpha: number, bottom: RGB): RGB {
  return [0, 1, 2].map(i => Math.round(top[i] * alpha + bottom[i] * (1 - alpha))) as RGB;
}

export function toHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export interface PairResult {
  theme: string;
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  ok: boolean;
}

export const PANELS = ['bg-main', 'bg-sidebar', 'bg-card', 'bg-elevated'] as const;
export const TEXT_TOKENS = [
  'text-primary', 'text-secondary', 'text-muted',
  'accent-primary', 'accent-secondary',
  'risk-low', 'risk-elevated', 'risk-high', 'risk-critical',
  'tactic-authority', 'tactic-allegation', 'tactic-threat', 'tactic-isolation', 'tactic-urgency',
  'tactic-demand', 'tactic-credential', 'tactic-legitimate', 'tactic-other',
] as const;
/** Coloured text that is also used on a 10-20 % tint of itself (chips, badges, notices). */
export const TINTED_TEXT = [
  'accent-primary', 'accent-secondary', 'risk-low', 'risk-elevated', 'risk-high', 'risk-critical',
] as const;
/** Non-text UI that must be distinguishable from the panel: 3:1 (WCAG 1.4.11). */
export const GRAPHIC_TOKENS = [
  'border-strong', 'border-focus',
  'link-observed', 'link-candidate', 'link-disputed', 'link-verified', 'link-structural',
  'node-entity', 'risk-low', 'risk-elevated', 'risk-high', 'risk-critical',
] as const;
/** Solid fills that carry text in the main-background colour (primary buttons, the erase button). */
export const FILLS_WITH_BG_TEXT = ['accent-primary', 'risk-critical'] as const;

/** Every pair the UI uses, with its WCAG AA minimum. */
export function auditTheme(theme: string, t: TokenSet): PairResult[] {
  const res: PairResult[] = [];
  const need = (name: string): RGB => {
    const v = t[name];
    if (!v) throw new Error(`${theme}: missing token --vg-${name}`);
    return v;
  };
  const push = (fg: string, bg: string, a: RGB, b: RGB, min: number) => {
    const ratio = contrastRatio(a, b);
    res.push({ theme, fg, bg, ratio: Math.round(ratio * 100) / 100, min, ok: ratio >= min });
  };
  for (const p of PANELS) {
    for (const f of TEXT_TOKENS) push(f, p, need(f), need(p), 4.5);
    for (const g of GRAPHIC_TOKENS) push(g, p, need(g), need(p), 3);
    for (const f of TINTED_TEXT) {
      for (const alpha of [0.1, 0.2]) push(f, `${f}/${alpha * 100} on ${p}`, need(f), over(need(f), alpha, need(p)), 4.5);
    }
    // Transcript highlight: primary text on a 20 % tactic tint.
    for (const f of TEXT_TOKENS.filter(x => x.startsWith('tactic-'))) {
      push('text-primary', `${f}/20 on ${p}`, need('text-primary'), over(need(f), 0.2, need(p)), 4.5);
    }
  }
  for (const fill of FILLS_WITH_BG_TEXT) push('bg-main (as text)', fill, need('bg-main'), need(fill), 4.5);
  return res;
}
