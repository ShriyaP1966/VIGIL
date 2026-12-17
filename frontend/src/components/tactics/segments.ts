import type { InjectionSpan, TacticSpan } from '../../types';
import { cssVar } from '../../theme/colors';

/** Display order of tactic labels; the first label present on a segment decides its colour. */
export const LABEL_ORDER = [
  'AUTHORITY_IMPERSONATION', 'FALSE_ALLEGATION', 'THREAT_INTIMIDATION', 'ISOLATION', 'URGENCY',
  'FINANCIAL_DEMAND', 'CREDENTIAL_REQUEST', 'LEGITIMATE', 'OTHER_SUSPICIOUS',
] as const;

/** CSS-variable token per tactic label; each has a light and a dark value in src/index.css (WCAG AA as text). */
export const LABEL_TOKENS: Record<string, string> = {
  AUTHORITY_IMPERSONATION: 'tactic-authority',
  FALSE_ALLEGATION: 'tactic-allegation',
  THREAT_INTIMIDATION: 'tactic-threat',
  ISOLATION: 'tactic-isolation',
  URGENCY: 'tactic-urgency',
  FINANCIAL_DEMAND: 'tactic-demand',
  CREDENTIAL_REQUEST: 'tactic-credential',
  LEGITIMATE: 'tactic-legitimate',
  OTHER_SUSPICIOUS: 'tactic-other',
};

/** Theme-aware colour per tactic label (follows light / dark mode). */
export const LABEL_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(LABEL_TOKENS).map(([label, token]) => [label, cssVar(token)]),
);

/** The same colour at an opacity, for highlight backgrounds. */
export function labelTint(label: string, alpha: number): string {
  return cssVar(LABEL_TOKENS[label] ?? 'tactic-other', alpha);
}

export const LABEL_NAMES: Record<string, string> = {
  AUTHORITY_IMPERSONATION: 'Authority claim',
  FALSE_ALLEGATION: 'Allegation',
  THREAT_INTIMIDATION: 'Threat',
  ISOLATION: 'Isolation',
  URGENCY: 'Urgency',
  FINANCIAL_DEMAND: 'Payment demand',
  CREDENTIAL_REQUEST: 'Credential request',
  LEGITIMATE: 'Benign cue',
  OTHER_SUSPICIOUS: 'Other suspicious',
};

export interface Segment {
  text: string;
  labels: string[];        // tactic labels covering this segment, in LABEL_ORDER
  injection: string[];     // injection rule ids covering this segment
}

/**
 * Split `text` into segments at every span boundary so overlapping tactic and injection spans can be
 * rendered together. Spans are clamped to the text; empty or inverted spans are ignored.
 */
export function buildSegments(text: string, tactics: TacticSpan[], injection: InjectionSpan[] = []): Segment[] {
  if (!text) return [];
  const clamp = (n: number) => Math.max(0, Math.min(text.length, n));
  const t = tactics.map(s => ({ ...s, start: clamp(s.start), end: clamp(s.end) })).filter(s => s.end > s.start);
  const inj = injection.map(s => ({ ...s, start: clamp(s.start), end: clamp(s.end) })).filter(s => s.end > s.start);

  const cuts = new Set<number>([0, text.length]);
  for (const s of [...t, ...inj]) { cuts.add(s.start); cuts.add(s.end); }
  const points = [...cuts].sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]];
    const labels = LABEL_ORDER.filter(l => t.some(s => s.label === l && s.start <= from && s.end >= to));
    const rules = [...new Set(inj.filter(s => s.start <= from && s.end >= to).map(s => s.rule_id))];
    segments.push({ text: text.slice(from, to), labels: [...labels], injection: rules });
  }
  return segments;
}

/** Observed stage order -> display model for the six canonical stages plus the credential branch. */
export const CANONICAL_STAGES = ['AUTHORITY', 'ALLEGATION', 'THREAT', 'ISOLATION', 'URGENCY', 'DEMAND'] as const;

export interface StageChip {
  stage: string;
  observed: boolean;
  order: number | null;   // 1-based position in the order stages first appeared
}

export function stageChips(sequence: string[] | undefined): StageChip[] {
  const seq = Array.isArray(sequence) ? sequence : [];
  return CANONICAL_STAGES.map(stage => {
    const at = seq.indexOf(stage);
    return { stage, observed: at >= 0, order: at >= 0 ? at + 1 : null };
  });
}

/** True when the observed stages appear in the canonical order (a partial call is still "in order"). */
export function isCanonicalOrder(sequence: string[] | undefined): boolean {
  const idx = (sequence ?? []).map(s => (CANONICAL_STAGES as readonly string[]).indexOf(s)).filter(i => i >= 0);
  return idx.every((v, i) => i === 0 || idx[i - 1] < v);
}

export interface AlignmentRow {
  id: number;
  cells: StageChip[];
  inOrder: boolean;
}

/** One row per incident with the six stages as columns (the order each stage appeared, or null), for the
 *  side-by-side playbook comparison. `inOrder` is false when a stage came earlier than a stage that precedes it. */
export function alignmentRows(rows: Array<{ id: number; sequence: string[] | undefined }>): AlignmentRow[] {
  return rows.map(r => ({ id: r.id, cells: stageChips(r.sequence), inOrder: isCanonicalOrder(r.sequence) }));
}
