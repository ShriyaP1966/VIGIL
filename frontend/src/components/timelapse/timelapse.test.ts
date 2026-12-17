import { describe, expect, it } from 'vitest';
import type { ScenarioRun } from '../../types';
import source from './timelapse.ts?raw';
import viewSource from './RotationTimelapse.tsx?raw';
import cbi0 from '../../../public/demo-data/scenario_digital_arrest_cbi__r0.json';
import cbi25 from '../../../public/demo-data/scenario_digital_arrest_cbi__r25.json';
import cbi50 from '../../../public/demo-data/scenario_digital_arrest_cbi__r50.json';
import cbi75 from '../../../public/demo-data/scenario_digital_arrest_cbi__r75.json';
import cbi100 from '../../../public/demo-data/scenario_digital_arrest_cbi__r100.json';
import kyc0 from '../../../public/demo-data/scenario_bank_kyc_link__r0.json';
import kyc25 from '../../../public/demo-data/scenario_bank_kyc_link__r25.json';
import kyc50 from '../../../public/demo-data/scenario_bank_kyc_link__r50.json';
import kyc75 from '../../../public/demo-data/scenario_bank_kyc_link__r75.json';
import kyc100 from '../../../public/demo-data/scenario_bank_kyc_link__r100.json';
import {
  TIMELAPSE_LEVELS, buildTimelapse, describeStep, initialPlay, playReducer, stepIntervalMs, type Frame, type PlayState,
} from './timelapse';

const frames = (runs: unknown[]): Frame[] => runs.map((r, i) => ({ rotation: TIMELAPSE_LEVELS[i], run: r as ScenarioRun }));
const cbi = () => buildTimelapse(frames([cbi0, cbi25, cbi50, cbi75, cbi100]));

describe('building the time-lapse from the stored scenario runs', () => {
  it('has one step per rotation level, in order, whatever order the runs arrive in', () => {
    const shuffled = frames([cbi0, cbi25, cbi50, cbi75, cbi100]).reverse();
    const t = buildTimelapse(shuffled);
    expect(t.steps.map(s => s.label)).toEqual(['0.00', '0.25', '0.50', '0.75', '1.00']);
    expect(t.incidents).toEqual(['inc_0001', 'inc_0002', 'inc_0003']);
  });

  it('copies every count from the run at that step, inventing nothing in between', () => {
    const t = cbi();
    const runs = [cbi0, cbi25, cbi50, cbi75, cbi100];
    t.steps.forEach((s, i) => expect(s.summary).toEqual(runs[i].summary));
    expect(t.steps.map(s => s.summary.observed_links)).toEqual([3, 3, 2, 0, 0]);
  });

  it('tracks shared identifiers appearing and disappearing between steps', () => {
    const t = cbi();
    expect(t.steps[0].identifiers).toEqual(['PHONE:+919876552445']);
    expect(t.steps[0].appeared).toEqual([]);                      // nothing is "new" at the first step
    expect(t.steps[2].appeared).toEqual(['UPI_HANDLE:refund82@okhdfcbank']);
    expect(t.steps[3].identifiers).toEqual([]);
    expect(t.steps[3].disappeared).toEqual(['PHONE:+919876552445', 'UPI_HANDLE:refund82@okhdfcbank']);
  });

  it('follows each incident pair through the steps and marks status changes', () => {
    const p13 = cbi().steps.map(s => s.pairs.find(p => p.key === 'inc_0001|inc_0003')!);
    expect(p13.map(p => p.status)).toEqual(['OBSERVED_MATCH', 'OBSERVED_MATCH', 'CANDIDATE_ASSOCIATION', 'CANDIDATE_ASSOCIATION', 'CANDIDATE_ASSOCIATION']);
    expect(p13.map(p => p.changed)).toEqual([false, false, true, false, false]);
    expect(p13[2].previous).toBe('OBSERVED_MATCH');
    expect(p13[2].shared).toEqual([]);
  });

  it('pins the most frequent Script DNA per incident and reports the steps where it differs', () => {
    const t = cbi();
    expect(t.reference.inc_0002.code).toBe('A-L-T-I-U-D');     // 3 of 5 steps; A-L at the other 2
    expect(t.reference.inc_0002.steps).toBe(3);
    expect(t.dnaConstant).toBe(false);
    expect(t.dnaDifferentAt).toEqual([0, 1]);
    expect(t.steps[0].dna.find(d => d.incident === 'inc_0002')).toMatchObject({ code: 'A-L', sameAsReference: false });
  });

  it('reports a constant strip when the stages never change (bank KYC scenario)', () => {
    const t = buildTimelapse(frames([kyc0, kyc25, kyc50, kyc75, kyc100]));
    expect(t.dnaConstant).toBe(true);
    expect(t.dnaDifferentAt).toEqual([]);
    expect(t.steps[2].identifiers.length).toBeGreaterThan(0);
    expect(t.steps[1].identifiers).toEqual([]);
  });

  it('refuses mixed scenarios and an empty list', () => {
    expect(() => buildTimelapse([])).toThrow();
    expect(() => buildTimelapse([{ rotation: 0, run: cbi0 as ScenarioRun }, { rotation: 1, run: kyc100 as ScenarioRun }])).toThrow(/same scenario/);
  });

  it('describes a step in one sentence for screen readers', () => {
    expect(describeStep(cbi(), 3)).toBe(
      'Step 4 of 5, rotation 0.75: 0 observed, 3 candidate, 0 disputed links; no identifier shared; Script DNA unchanged.');
    expect(describeStep(cbi(), 0)).toContain('Script DNA differs for inc_0002, inc_0003');
  });
});

describe('playback state machine', () => {
  const run = (s: PlayState, ...types: string[]) => types.reduce((acc, t) => playReducer(acc, { type: t } as any), s);

  it('starts paused on the first step', () => {
    expect(initialPlay(5)).toEqual({ index: 0, playing: false, count: 5 });
  });

  it('a tick advances only while playing and stops at the last step', () => {
    let s = initialPlay(5);
    expect(playReducer(s, { type: 'tick' })).toBe(s);
    s = run(s, 'play', 'tick', 'tick', 'tick');
    expect(s).toMatchObject({ index: 3, playing: true });
    s = run(s, 'tick');
    expect(s).toMatchObject({ index: 4, playing: false });
    expect(run(s, 'tick')).toMatchObject({ index: 4, playing: false });
  });

  it('play at the end starts again from the first step', () => {
    expect(run(initialPlay(5), 'last', 'play')).toMatchObject({ index: 0, playing: true });
  });

  it('stepping and seeking pause playback and stay in range', () => {
    const playing = run(initialPlay(5), 'play');
    expect(playReducer(playing, { type: 'next' })).toMatchObject({ index: 1, playing: false });
    expect(run(initialPlay(5), 'prev')).toMatchObject({ index: 0 });
    expect(run(initialPlay(5), 'last', 'next')).toMatchObject({ index: 4 });
    expect(playReducer(playing, { type: 'seek', index: 9 })).toMatchObject({ index: 4, playing: false });
    expect(playReducer(playing, { type: 'seek', index: -3 })).toMatchObject({ index: 0 });
    expect(playReducer(playing, { type: 'seek', index: 2.4 })).toMatchObject({ index: 2 });
  });

  it('toggle switches between play and pause; reset returns to a paused first step', () => {
    const s = run(initialPlay(5), 'toggle');
    expect(s.playing).toBe(true);
    expect(run(s, 'toggle').playing).toBe(false);
    expect(playReducer(run(s, 'tick'), { type: 'reset', count: 3 })).toEqual({ index: 0, playing: false, count: 3 });
  });

  it('cannot play a single step or nothing', () => {
    expect(run(initialPlay(1), 'play').playing).toBe(false);
    expect(run(initialPlay(0), 'play', 'next').index).toBe(0);
  });

  it('is slower under reduced motion', () => {
    expect(stepIntervalMs(true)).toBeGreaterThan(stepIntervalMs(false));
  });
});

describe('wording', () => {
  it('uses none of the forbidden wording and never claims who ran a script', () => {
    const text = (source + viewSource).toLowerCase();
    for (const w of ['confirmed campaign', 'criminal', 'guilty', 'real-time call protection', 'same group', 'same person', 'same gang']) {
      expect(text).not.toContain(w);
    }
  });
});
