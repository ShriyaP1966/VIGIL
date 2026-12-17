/**
 * Rotation time-lapse for the Scenario Lab. Pure, so the step logic is unit-tested.
 *
 * Each step is a separate deterministic replay of the same synthetic scenario at a higher identifier-rotation level
 * (0, 0.25, 0.5, 0.75, 1). Nothing is interpolated or invented between steps: every value shown comes from that step's
 * scenario run. Script DNA is the reference strip that stays pinned while the shared identifiers and the link states
 * change; if an incident's stages differ at some step, that is reported, never hidden.
 */
import type { ScenarioRun } from '../../types';
import { compareDna, scriptDna } from '../dna/dna';

export const TIMELAPSE_LEVELS: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

export interface Frame {
  rotation: number;
  run: ScenarioRun;
}

export type LinkState = 'OBSERVED_MATCH' | 'CANDIDATE_ASSOCIATION' | 'DISPUTED_ASSOCIATION' | 'NONE' | string;

export interface PairStep {
  key: string;
  a: string;
  b: string;
  /** NONE when the pipeline made no link for this pair at this step. */
  status: LinkState;
  shared: string[];
  confidence: number | null;
  /** Status at the previous step (null at the first step). */
  previous: LinkState | null;
  changed: boolean;
}

export interface DnaStep {
  incident: string;
  sequence: string[];
  code: string;
  /** True when this step's stages equal the pinned reference strip for the incident. */
  sameAsReference: boolean;
}

export interface TimelapseStep {
  index: number;
  rotation: number;
  /** "0.50" */
  label: string;
  identifiers: string[];
  /** Shared identifiers new at this step (empty at the first step). */
  appeared: string[];
  /** Shared identifiers shared at the previous step but not at this one. */
  disappeared: string[];
  pairs: PairStep[];
  summary: ScenarioRun['summary'];
  dna: DnaStep[];
}

export interface Timelapse {
  name: string;
  steps: TimelapseStep[];
  incidents: string[];
  /** The pinned strip per incident: its most frequent stage sequence across the steps (ties: the earliest). */
  reference: Record<string, { sequence: string[]; code: string; steps: number }>;
  /** True when every incident shows its reference strip at every step. */
  dnaConstant: boolean;
  /** Indexes of the steps where at least one incident's stages differ from its reference strip. */
  dnaDifferentAt: number[];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const seqKey = (s: readonly string[]) => s.join('>');
const sortUnique = (xs: Iterable<string>) => [...new Set(xs)].sort();

export function stepLabel(rotation: number): string {
  return rotation.toFixed(2);
}

/** Build the time-lapse from scenario runs. Frames may arrive in any order; they are sorted by rotation. */
export function buildTimelapse(frames: Frame[]): Timelapse {
  if (frames.length === 0) throw new Error('A time-lapse needs at least one step.');
  const sorted = [...frames].sort((x, y) => x.rotation - y.rotation);
  const name = sorted[0].run.name;
  if (sorted.some(f => f.run.name !== name)) throw new Error('All steps must come from the same scenario.');

  const incidents = sortUnique(sorted.flatMap(f => f.run.incidents.map(i => i.id)));
  const pairKeys = sortUnique(sorted.flatMap(f => f.run.links.map(l => pairKey(l.a, l.b))));

  // Reference strip per incident: the most frequent sequence across steps, ties broken by the earliest step.
  const reference: Timelapse['reference'] = {};
  for (const id of incidents) {
    const counts = new Map<string, { seq: string[]; n: number; first: number }>();
    sorted.forEach((f, idx) => {
      const seq = f.run.incidents.find(i => i.id === id)?.generator_stage_sequence ?? [];
      const k = seqKey(seq);
      const c = counts.get(k);
      if (c) c.n += 1; else counts.set(k, { seq: [...seq], n: 1, first: idx });
    });
    const best = [...counts.values()].sort((p, q) => q.n - p.n || p.first - q.first)[0];
    reference[id] = { sequence: best.seq, code: scriptDna(best.seq).code, steps: best.n };
  }

  const steps: TimelapseStep[] = [];
  sorted.forEach((f, index) => {
    const prev = steps[index - 1];
    const identifiers = sortUnique(f.run.links.flatMap(l => l.shared));
    const pairs: PairStep[] = pairKeys.map(key => {
      const [a, b] = key.split('|');
      const link = f.run.links.find(l => pairKey(l.a, l.b) === key);
      const status: LinkState = link ? link.status : 'NONE';
      const previous = prev ? prev.pairs.find(p => p.key === key)!.status : null;
      return {
        key, a, b, status, shared: link ? [...link.shared].sort() : [], confidence: link ? link.confidence : null,
        previous, changed: previous !== null && previous !== status,
      };
    });
    const dna: DnaStep[] = incidents.map(id => {
      const seq = [...(f.run.incidents.find(i => i.id === id)?.generator_stage_sequence ?? [])];
      const sameAsReference = compareDna(scriptDna(seq), scriptDna(reference[id].sequence)).identical;
      return { incident: id, sequence: seq, code: scriptDna(seq).code, sameAsReference };
    });
    steps.push({
      index, rotation: f.rotation, label: stepLabel(f.rotation), identifiers,
      appeared: prev ? identifiers.filter(x => !prev.identifiers.includes(x)) : [],
      disappeared: prev ? prev.identifiers.filter(x => !identifiers.includes(x)) : [],
      pairs, summary: f.run.summary, dna,
    });
  });

  const dnaDifferentAt = steps.filter(s => s.dna.some(d => !d.sameAsReference)).map(s => s.index);
  return { name, steps, incidents, reference, dnaConstant: dnaDifferentAt.length === 0, dnaDifferentAt };
}

/** One sentence for the current step, used as the live-region announcement and the scrubber's value text. */
export function describeStep(t: Timelapse, index: number): string {
  const s = t.steps[index];
  const n = t.steps.length;
  const ids = s.identifiers.length === 0 ? 'no identifier shared' : `${s.identifiers.length} shared identifier${s.identifiers.length === 1 ? '' : 's'}`;
  const dnaNote = s.dna.every(d => d.sameAsReference) ? 'Script DNA unchanged' : 'Script DNA differs for ' + s.dna.filter(d => !d.sameAsReference).map(d => d.incident).join(', ');
  return `Step ${index + 1} of ${n}, rotation ${s.label}: ${s.summary.observed_links} observed, ${s.summary.candidate_links} candidate, `
    + `${s.summary.disputed_links} disputed link${s.summary.disputed_links === 1 ? '' : 's'}; ${ids}; ${dnaNote}.`;
}

// ---------------------------------------------------------------------------------------------
// Playback: a small state machine driven by the controls and a timer.
// ---------------------------------------------------------------------------------------------

export interface PlayState {
  index: number;
  playing: boolean;
  count: number;
}

export type PlayAction =
  | { type: 'play' } | { type: 'pause' } | { type: 'toggle' }
  | { type: 'next' } | { type: 'prev' } | { type: 'first' } | { type: 'last' }
  | { type: 'seek'; index: number }
  | { type: 'tick' }
  | { type: 'reset'; count: number };

export const initialPlay = (count: number): PlayState => ({ index: 0, playing: false, count: Math.max(0, count) });

const clamp = (i: number, count: number) => (count <= 0 ? 0 : Math.min(count - 1, Math.max(0, Math.round(i))));

/**
 * Manual moves (next, previous, first, last, seek) pause playback. Play at the last step starts again from the first.
 * A timer tick advances one step while playing and stops at the last step (no endless loop).
 */
export function playReducer(s: PlayState, a: PlayAction): PlayState {
  const last = s.count - 1;
  switch (a.type) {
    case 'reset': return initialPlay(a.count);
    case 'play':
      if (s.count < 2) return { ...s, playing: false };
      return { ...s, playing: true, index: s.index >= last ? 0 : s.index };
    case 'pause': return s.playing ? { ...s, playing: false } : s;
    case 'toggle': return playReducer(s, { type: s.playing ? 'pause' : 'play' });
    case 'next': return { ...s, playing: false, index: clamp(s.index + 1, s.count) };
    case 'prev': return { ...s, playing: false, index: clamp(s.index - 1, s.count) };
    case 'first': return { ...s, playing: false, index: 0 };
    case 'last': return { ...s, playing: false, index: clamp(last, s.count) };
    case 'seek': return { ...s, playing: false, index: clamp(a.index, s.count) };
    case 'tick': {
      if (!s.playing) return s;
      const index = clamp(s.index + 1, s.count);
      return { ...s, index, playing: index < last };
    }
    default: return s;
  }
}

/** Time per step while playing. Slower under "reduce motion", where the change between steps is also not animated. */
export function stepIntervalMs(reducedMotion: boolean): number {
  return reducedMotion ? 3200 : 1800;
}
