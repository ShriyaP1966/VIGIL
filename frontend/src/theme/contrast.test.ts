import { describe, expect, it } from 'vitest';
import css from '../index.css?raw';
import { auditTheme, contrastRatio, over, parseTokenBlock, toHex } from './contrast';

// The real stylesheet, not a copy: changing a token re-runs this audit.
const light = parseTokenBlock(css, ':root');
const dark = parseTokenBlock(css, '.dark');

describe('contrast maths', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    // #767676 on white is the well-known 4.54:1 boundary colour.
    expect(contrastRatio([0x76, 0x76, 0x76], [255, 255, 255])).toBeCloseTo(4.54, 2);
  });
  it('composites a tint over a panel', () => {
    expect(over([255, 0, 0], 0.5, [0, 0, 255])).toEqual([128, 0, 128]);
    expect(toHex([6, 17, 15])).toBe('#06110F');
  });
});

describe('theme tokens', () => {
  it('both themes define the same tokens', () => {
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    expect(Object.keys(light).length).toBeGreaterThan(30);
  });

  for (const [name, tokens] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: every text, UI-border and graph-line pair meets WCAG AA`, () => {
      const failures = auditTheme(name, tokens)
        .filter(r => !r.ok)
        .map(r => `${r.fg} on ${r.bg}: ${r.ratio}:1 (needs ${r.min}:1)`);
      expect(failures).toEqual([]);
    });
  }
});
