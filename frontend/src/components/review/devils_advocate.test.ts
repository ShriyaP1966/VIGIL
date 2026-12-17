import { describe, expect, it, vi } from 'vitest';
import source from './devils_advocate.ts?raw';
import controlsSource from './ReviewControls.tsx?raw';
import assoc1 from '../../../public/demo-data/association_1.json';
import assoc2 from '../../../public/demo-data/association_2.json';
import assoc4 from '../../../public/demo-data/association_4.json';
import campaign1 from '../../../public/demo-data/campaign_1.json';
import {
  AcceptBlockedError, NO_RULE_TEXT, REASON_MIN, acceptNote, caseAgainstHypothesis, caseAgainstLink, cleanReason,
  emptyGate, gateStatus, openItem, recordAccept, type CaseAgainst, type LinkRecord,
} from './devils_advocate';

const bareLink: LinkRecord = {
  status: 'OBSERVED_MATCH', match_type: 'EXACT_IDENTIFIER', similarity: null, base_confidence: 0.75,
  adjusted_confidence: 0.75, shared_entities: [{}], incidents: [{ id: 1 }, { id: 2 }],
  evidence: [{ incident_id: 1 }, { incident_id: 2 }], counter_evidence: [],
};

const openAll = (c: CaseAgainst) => c.items.reduce((s, i) => openItem(s, i.key), emptyGate());

describe('case against: built only from stored records', () => {
  it('lists every stored finding, worst first, with its own words', () => {
    const c = caseAgainstLink(assoc1 as unknown as LinkRecord);
    const rules = c.items.filter(i => i.source === 'RULE');
    expect(rules).toHaveLength(assoc1.counter_evidence.length);
    for (const f of assoc1.counter_evidence) expect(rules.map(r => r.title)).toContain(f.observation);
    expect(c.ruleFired).toBe(true);
    expect(c.noRuleText).toBeNull();
  });

  it('adds the candidate-only and no-shared-identifier facts for a playbook candidate link', () => {
    const c = caseAgainstLink(assoc2 as unknown as LinkRecord);
    const keys = c.items.map(i => i.key);
    expect(keys).toContain('record:no-shared-identifier');
    expect(keys).toContain('record:candidate-only');
  });

  it('states a dispute that is on record', () => {
    expect(caseAgainstLink(assoc4 as unknown as LinkRecord).items.map(i => i.key)).toContain('record:disputed');
  });

  it('with no finding and nothing on record, says so and invents nothing', () => {
    const c = caseAgainstLink(bareLink);
    expect(c.items).toEqual([]);
    expect(c.ruleFired).toBe(false);
    expect(c.noRuleText).toBe(NO_RULE_TEXT);
    expect(NO_RULE_TEXT).toBe('No counter-evidence rule fired. That does not mean none exists.');
  });

  it('notes excerpts that cover only one incident', () => {
    const c = caseAgainstLink({ ...bareLink, evidence: [{ incident_id: 1 }] });
    expect(c.items.map(i => i.key)).toEqual(['record:one-sided-excerpts']);
    expect(c.items[0].detail).toContain('INC-2');
  });

  it('for a hypothesis: stored findings plus candidate-only members', () => {
    const c = caseAgainstHypothesis(campaign1 as any);
    expect(c.items.filter(i => i.source === 'RULE')).toHaveLength(campaign1.counter_evidence.length);
    const cand = c.items.find(i => i.key === 'record:candidate-members');
    expect(cand?.title).toBe('1 of 3 members joined only through candidate links.');
  });
});

describe('the Accept gate', () => {
  const c = caseAgainstLink(assoc2 as unknown as LinkRecord);

  it('cannot record Accept with nothing opened', async () => {
    const send = vi.fn(async () => {});
    await expect(recordAccept(c, { ...emptyGate(), reason: 'A long enough reason' }, send)).rejects.toBeInstanceOf(AcceptBlockedError);
    expect(send).not.toHaveBeenCalled();
  });

  it('cannot record Accept with one item still unopened', async () => {
    const send = vi.fn(async () => {});
    let s = emptyGate();
    for (const i of c.items.slice(0, -1)) s = openItem(s, i.key);
    s = { ...s, reason: 'A long enough reason' };
    expect(gateStatus(c, s).canAccept).toBe(false);
    await expect(recordAccept(c, s, send)).rejects.toThrow(/Open every item/);
    expect(send).not.toHaveBeenCalled();
  });

  it('cannot record Accept with every item opened but no reason (or a blank one)', async () => {
    const send = vi.fn(async () => {});
    for (const reason of ['', '   ', '\n\n', 'short']) {
      const s = { ...openAll(c), reason };
      expect(gateStatus(c, s).allOpened).toBe(true);
      await expect(recordAccept(c, s, send)).rejects.toThrow(/one line/);
    }
    expect(send).not.toHaveBeenCalled();
    expect(REASON_MIN).toBeGreaterThan(5);
  });

  it('records ACCEPT once all steps are done, with the reason saved in the review note', async () => {
    const send = vi.fn(async () => {});
    await recordAccept(c, { ...openAll(c), reason: 'Same script\nand same callback line in both' }, send);
    expect(send).toHaveBeenCalledTimes(1);
    const [decision, note] = send.mock.calls[0] as unknown as [string, string];
    expect(decision).toBe('ACCEPT');
    expect(note).toContain(`all ${c.items.length} items`);
    expect(note).toContain('Same script and same callback line in both');
    expect(note).not.toContain('\n');
  });

  it('with no findings, still requires the reason and keeps the caveat in the note', async () => {
    const empty = caseAgainstLink(bareLink);
    const send = vi.fn(async () => {});
    await expect(recordAccept(empty, emptyGate(), send)).rejects.toBeInstanceOf(AcceptBlockedError);
    await recordAccept(empty, { ...emptyGate(), reason: 'Identifier checked by hand' }, send);
    expect((send.mock.calls[0] as unknown as [string, string])[1]).toContain('does not mean none exists');
  });

  it('opening an item twice changes nothing; reasons are one line and capped', () => {
    const s = openItem(emptyGate(), 'x');
    expect(openItem(s, 'x')).toBe(s);
    expect(cleanReason('  a\nb  ')).toBe('a b');
    expect(cleanReason('z'.repeat(500))).toHaveLength(200);
    expect(acceptNote(c, 'why').endsWith(': why')).toBe(true);
  });
});

describe('it never sets a link status by itself', () => {
  it('never produces OBSERVED_MATCH or ANALYST_VERIFIED_ASSOCIATION', async () => {
    const sent: unknown[] = [];
    for (const rec of [assoc1, assoc2, assoc4]) {
      const c = caseAgainstLink(rec as unknown as LinkRecord);
      await recordAccept(c, { ...openAll(c), reason: 'checked by hand twice' }, async (d, n) => { sent.push(d, n); });
      sent.push(c);
    }
    const h = caseAgainstHypothesis(campaign1 as any);
    sent.push(h, acceptNote(h, 'checked by hand'));
    const out = JSON.stringify(sent);
    expect(out).not.toContain('OBSERVED_MATCH');
    expect(out).not.toContain('ANALYST_VERIFIED_ASSOCIATION');
    // Neither the module nor the review controls name those statuses at all.
    for (const src of [source, controlsSource]) {
      expect(src).not.toContain('OBSERVED_MATCH');
      expect(src).not.toContain('ANALYST_VERIFIED_ASSOCIATION');
    }
  });

  it('uses none of the forbidden wording', () => {
    const c = caseAgainstHypothesis(campaign1 as any);
    const text = [source, controlsSource, JSON.stringify(c)].join('\n').toLowerCase();
    for (const w of ['confirmed campaign', 'criminal', 'guilty', 'real-time call protection']) expect(text).not.toContain(w);
  });
});
