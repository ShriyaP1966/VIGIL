/**
 * Script DNA: a compact strip of an incident's playbook stages in the order they were first observed, computed
 * only from the stage sequence the pipeline already stored (analysis fingerprint). It describes the STRUCTURE of a
 * script, so it can show that two incidents follow the same kind of script (a script family). It never identifies
 * who ran a script: not a group, a person or an organisation.
 *
 * Pure functions, no I/O, unit-tested in dna.test.ts.
 */

export type DnaStage = 'AUTHORITY' | 'ALLEGATION' | 'THREAT' | 'ISOLATION' | 'URGENCY' | 'DEMAND';
export type DnaPattern = 'solid' | 'diagonal' | 'cross' | 'dots' | 'horizontal' | 'vertical' | 'checker';

export interface DnaStageInfo {
  letter: string;          // readable without colour
  name: string;
  token: string;           // CSS-variable colour token (light and dark values in src/index.css)
  pattern: DnaPattern;     // readable without colour
}

/** Canonical playbook order. Each stage has its own letter, pattern and colour, so the strip never relies on colour. */
export const DNA_STAGES: Record<DnaStage, DnaStageInfo> = {
  AUTHORITY: { letter: 'A', name: 'Authority claim', token: 'tactic-authority', pattern: 'solid' },
  ALLEGATION: { letter: 'L', name: 'Allegation', token: 'tactic-allegation', pattern: 'diagonal' },
  THREAT: { letter: 'T', name: 'Threat', token: 'tactic-threat', pattern: 'cross' },
  ISOLATION: { letter: 'I', name: 'Isolation', token: 'tactic-isolation', pattern: 'dots' },
  URGENCY: { letter: 'U', name: 'Urgency', token: 'tactic-urgency', pattern: 'horizontal' },
  DEMAND: { letter: 'D', name: 'Payment demand', token: 'tactic-demand', pattern: 'vertical' },
};
export const CANONICAL_ORDER = Object.keys(DNA_STAGES) as DnaStage[];

/** The credential request is a parallel branch: the pipeline stores THAT it happened, not where in the order. */
export const CREDENTIAL_INFO: DnaStageInfo = { letter: 'C', name: 'Credential request', token: 'tactic-credential', pattern: 'checker' };

export interface DnaStrand extends DnaStageInfo {
  stage: DnaStage;
  /** 1-based position in the order the stages first appeared. */
  position: number;
}

export interface ScriptDna {
  strands: DnaStrand[];
  credential: boolean;
  /** True when the observed stages keep the canonical relative order (a partial script can still be in order). */
  inCanonicalOrder: boolean;
  /** Text form, e.g. "A-L-T-I-U-D +C". "none" when no stage was observed. */
  code: string;
  /** Stage names in the input that are not playbook stages (ignored, reported so nothing is hidden). */
  ignored: string[];
}

const isStage = (s: string): s is DnaStage => (CANONICAL_ORDER as string[]).includes(s);

export function scriptDna(sequence: readonly string[] | null | undefined, credentialRequested = false): ScriptDna {
  const seen = new Set<DnaStage>();
  const strands: DnaStrand[] = [];
  const ignored: string[] = [];
  for (const raw of Array.isArray(sequence) ? sequence : []) {
    const s = String(raw).toUpperCase();
    if (!isStage(s)) { if (!ignored.includes(String(raw))) ignored.push(String(raw)); continue; }
    if (seen.has(s)) continue;                                   // first appearance only
    seen.add(s);
    strands.push({ stage: s, position: strands.length + 1, ...DNA_STAGES[s] });
  }
  const idx = strands.map(x => CANONICAL_ORDER.indexOf(x.stage));
  const inCanonicalOrder = idx.every((v, i) => i === 0 || idx[i - 1] < v);
  const letters = strands.map(x => x.letter).join('-');
  const code = `${letters || 'none'}${credentialRequested ? ' +C' : ''}`;
  return { strands, credential: !!credentialRequested, inCanonicalOrder, code, ignored };
}

/** One column of a side-by-side alignment. `same` = both scripts have this stage at this aligned point. */
export interface DnaColumn {
  a: DnaStrand | null;
  b: DnaStrand | null;
  same: boolean;
}

export interface DnaComparison {
  columns: DnaColumn[];
  /** Stages both scripts share in the same relative order (longest common subsequence). */
  sharedInOrder: number;
  /** Index into `columns` of the first point where the scripts differ, or null if the stage strips are identical. */
  firstDivergence: number | null;
  /** Number of columns where the scripts differ. */
  divergences: number;
  credentialDiffers: boolean;
  identical: boolean;
  /** Plain-language summary. Describes script structure only. */
  summary: string;
}

/**
 * Aligns two strips on their longest common subsequence of stages, so the shared backbone lines up and the
 * places where the scripts diverge (a stage only one of them has, or the same stages in a different order) stand
 * out. Deterministic: ties keep script A's order.
 */
export function compareDna(a: ScriptDna, b: ScriptDna, labelA = 'A', labelB = 'B'): DnaComparison {
  const x = a.strands, y = b.strands;
  const n = x.length, m = y.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i][j] = x[i].stage === y[j].stage ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }
  const columns: DnaColumn[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i].stage === y[j].stage) { columns.push({ a: x[i], b: y[j], same: true }); i++; j++; }
    else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) { columns.push({ a: x[i], b: null, same: false }); i++; }
    else { columns.push({ a: null, b: y[j], same: false }); j++; }
  }
  const sharedInOrder = L[0][0];
  const firstDivergence = columns.findIndex(c => !c.same);
  const divergences = columns.filter(c => !c.same).length;
  const credentialDiffers = a.credential !== b.credential;
  const identical = divergences === 0 && !credentialDiffers;

  const parts: string[] = [];
  if (n === 0 && m === 0) {
    parts.push('Neither incident shows a playbook stage, so there is no script to compare.');
  } else if (divergences === 0) {
    parts.push(`Same ${sharedInOrder} stage${sharedInOrder === 1 ? '' : 's'} in the same order.`);
  } else {
    parts.push(`${sharedInOrder} stage${sharedInOrder === 1 ? '' : 's'} shared in the same order.`);
    const c = columns[firstDivergence];
    const where = `position ${firstDivergence + 1}`;
    if (c.a && !c.b) parts.push(`First difference at ${where}: only ${labelA} has ${c.a.name.toLowerCase()} there.`);
    else if (c.b && !c.a) parts.push(`First difference at ${where}: only ${labelB} has ${c.b.name.toLowerCase()} there.`);
    const onlyA = columns.filter(k => k.a && !k.b).map(k => k.a!.stage);
    const onlyB = columns.filter(k => k.b && !k.a).map(k => k.b!.stage);
    const reordered = onlyA.filter(s => onlyB.includes(s));
    if (reordered.length) parts.push(`Same stage${reordered.length === 1 ? '' : 's'} in a different order: ${reordered.map(s => DNA_STAGES[s].name.toLowerCase()).join(', ')}.`);
  }
  if (credentialDiffers) parts.push(`Only ${a.credential ? labelA : labelB} asks for a credential.`);
  parts.push('This compares script structure (a script family) only; it does not identify who ran either script.');
  return { columns, sharedInOrder, firstDivergence: firstDivergence < 0 ? null : firstDivergence, divergences, credentialDiffers, identical, summary: parts.join(' ') };
}

/** Accessible one-line description of a strip, for aria-label and title. */
export function describeDna(d: ScriptDna): string {
  if (d.strands.length === 0) return `Script DNA: no playbook stage observed${d.credential ? '; a credential request was observed' : ''}.`;
  const order = d.strands.length >= 2 ? (d.inCanonicalOrder ? 'usual order' : 'unusual order') : 'one stage';
  return `Script DNA: ${d.strands.map(s => s.name).join(', then ')} (${d.strands.length} of 6 stages, ${order})${d.credential ? '; a credential request was also observed' : ''}.`;
}
