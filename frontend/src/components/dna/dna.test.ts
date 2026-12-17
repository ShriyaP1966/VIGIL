import { describe, expect, it } from 'vitest';
import { CANONICAL_ORDER, CREDENTIAL_INFO, DNA_STAGES, compareDna, describeDna, scriptDna } from './dna';
import dnaSource from './dna.ts?raw';
import stripSource from './ScriptDnaStrip.tsx?raw';
import incidents from '../../../public/demo-data/incidents.json';

const FULL = ['AUTHORITY', 'ALLEGATION', 'THREAT', 'ISOLATION', 'URGENCY', 'DEMAND'];

describe('scriptDna', () => {
  it('keeps the observed order, first appearance only', () => {
    const d = scriptDna(['AUTHORITY', 'THREAT', 'AUTHORITY', 'DEMAND']);
    expect(d.strands.map(s => s.stage)).toEqual(['AUTHORITY', 'THREAT', 'DEMAND']);
    expect(d.strands.map(s => s.position)).toEqual([1, 2, 3]);
    expect(d.code).toBe('A-T-D');
    expect(d.inCanonicalOrder).toBe(true);
  });

  it('flags an unusual order and records the credential branch separately', () => {
    const d = scriptDna(['DEMAND', 'URGENCY', 'ISOLATION', 'AUTHORITY'], true);
    expect(d.inCanonicalOrder).toBe(false);
    expect(d.credential).toBe(true);
    expect(d.code).toBe('D-U-I-A +C');
  });

  it('handles empty, missing and unknown input without inventing stages', () => {
    expect(scriptDna(undefined).strands).toEqual([]);
    expect(scriptDna(null).code).toBe('none');
    const d = scriptDna(['AUTHORITY', 'MYSTERY', 'urgency']);
    expect(d.strands.map(s => s.stage)).toEqual(['AUTHORITY', 'URGENCY']);
    expect(d.ignored).toEqual(['MYSTERY']);
  });

  it('gives every stage a distinct letter AND a distinct pattern, so it is readable without colour', () => {
    const all = [...CANONICAL_ORDER.map(s => DNA_STAGES[s]), CREDENTIAL_INFO];
    expect(new Set(all.map(s => s.letter)).size).toBe(all.length);
    expect(new Set(all.map(s => s.pattern)).size).toBe(all.length);
    expect(new Set(all.map(s => s.token)).size).toBe(all.length);
  });

  it('describes a strip in words for screen readers', () => {
    expect(describeDna(scriptDna(['AUTHORITY', 'DEMAND'], true))).toBe(
      'Script DNA: Authority claim, then Payment demand (2 of 6 stages, usual order); a credential request was also observed.');
    expect(describeDna(scriptDna([]))).toContain('no playbook stage');
  });

  it('is computed from the stored stage sequence of the demo incidents, unchanged', () => {
    for (const inc of incidents as Array<{ stage_sequence: string[]; credential_requested: boolean }>) {
      const d = scriptDna(inc.stage_sequence, inc.credential_requested);
      expect(d.strands.map(s => s.stage)).toEqual(inc.stage_sequence);
    }
  });
});

describe('compareDna', () => {
  it('identical scripts line up with no divergence', () => {
    const c = compareDna(scriptDna(FULL), scriptDna(FULL));
    expect(c.identical).toBe(true);
    expect(c.firstDivergence).toBeNull();
    expect(c.sharedInOrder).toBe(6);
    expect(c.summary).toMatch(/^Same 6 stages in the same order\./);
  });

  it('a cut-off script lines up with the full one and diverges where it stops', () => {
    const c = compareDna(scriptDna(FULL), scriptDna(['AUTHORITY', 'ALLEGATION', 'URGENCY', 'DEMAND']), 'INC-1', 'INC-2');
    expect(c.sharedInOrder).toBe(4);
    expect(c.columns.map(k => [k.a?.letter ?? '-', k.b?.letter ?? '-'])).toEqual([
      ['A', 'A'], ['L', 'L'], ['T', '-'], ['I', '-'], ['U', 'U'], ['D', 'D'],
    ]);
    expect(c.firstDivergence).toBe(2);
    expect(c.divergences).toBe(2);
    expect(c.summary).toContain('First difference at position 3: only INC-1 has threat there.');
  });

  it('a reversed script shares one stage in order and reports the reordering', () => {
    const c = compareDna(scriptDna(['AUTHORITY', 'ISOLATION', 'URGENCY', 'DEMAND']), scriptDna(['DEMAND', 'URGENCY', 'ISOLATION', 'AUTHORITY']));
    expect(c.sharedInOrder).toBe(1);
    expect(c.identical).toBe(false);
    expect(c.summary).toMatch(/different order/);
  });

  it('notices when only one script asks for a credential', () => {
    const c = compareDna(scriptDna(FULL, true), scriptDna(FULL, false), 'X', 'Y');
    expect(c.divergences).toBe(0);
    expect(c.credentialDiffers).toBe(true);
    expect(c.identical).toBe(false);
    expect(c.summary).toContain('Only X asks for a credential.');
  });

  it('is symmetric in what it shares and deterministic', () => {
    const a = scriptDna(['AUTHORITY', 'THREAT', 'DEMAND']);
    const b = scriptDna(['AUTHORITY', 'URGENCY', 'DEMAND']);
    expect(compareDna(a, b).sharedInOrder).toBe(compareDna(b, a).sharedInOrder);
    expect(compareDna(a, b)).toEqual(compareDna(a, b));
  });

  it('always says it describes script structure only, and never claims an identity', () => {
    const forbidden = /confirmed campaign|criminal|guilty|same (group|person|gang|actor)|identif(y|ies) the (group|person)/i;
    for (const [x, y] of [[FULL, FULL], [FULL, []], [['DEMAND'], ['AUTHORITY']]] as const) {
      const s = compareDna(scriptDna(x), scriptDna(y)).summary;
      expect(s).toContain('does not identify who ran either script');
      expect(s).not.toMatch(forbidden);
    }
    expect(dnaSource + stripSource).not.toMatch(/confirmed campaign|criminal|guilty/i);
  });
});
