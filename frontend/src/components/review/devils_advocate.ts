/**
 * Devil's advocate review: "The case against this", shown before an analyst can record Accept.
 *
 * Built ONLY from what is stored: the counter-evidence findings the rules recorded, plus plain facts about the link or
 * hypothesis itself (no shared identifier, candidate-only membership, an existing dispute). Nothing here invents a
 * reason, and nothing here decides a status: the only thing it can send is the analyst's ACCEPT decision with a note,
 * through the existing review endpoint, and only after every item has been opened and a one-line reason is given.
 * Pure, so the gate is unit-tested.
 */
import type { ReviewDecision } from '../../types';

export type CaseSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

export interface CaseItem {
  /** Stable key, used to track which items the analyst has opened. */
  key: string;
  /** RULE: a stored counter-evidence finding. RECORD: a fact read from the stored link or hypothesis. */
  source: 'RULE' | 'RECORD';
  title: string;
  detail: string;
  severity?: CaseSeverity;
  ruleId?: string;
}

export interface CaseAgainst {
  items: CaseItem[];
  /** True when at least one counter-evidence rule recorded a finding. */
  ruleFired: boolean;
  /** Shown when no rule fired. Absence of findings is not evidence of a sound link. */
  noRuleText: string | null;
}

export const NO_RULE_TEXT = 'No counter-evidence rule fired. That does not mean none exists.';

interface StoredFinding {
  id?: number;
  rule_id: string;
  severity: CaseSeverity;
  observation: string;
  explanation: string;
  association_id?: number;
}

const RANK: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const pct = (x: number) => `${Math.round(x * 100)}%`;

function findingItems(findings: StoredFinding[], keyPrefix: string): CaseItem[] {
  return [...findings]
    .sort((a, b) => (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9) || a.rule_id.localeCompare(b.rule_id))
    .map((f, i) => ({
      key: `${keyPrefix}:${f.rule_id}:${f.association_id ?? ''}:${f.id ?? i}`,
      source: 'RULE' as const,
      title: f.observation,
      detail: f.explanation,
      severity: f.severity,
      ruleId: f.rule_id,
    }));
}

function finish(items: CaseItem[], findingCount: number): CaseAgainst {
  return { items, ruleFired: findingCount > 0, noRuleText: findingCount > 0 ? null : NO_RULE_TEXT };
}

/** The fields of a stored link this needs (AssociationInspectorData satisfies it). */
export interface LinkRecord {
  status: string;
  match_type: string;
  similarity?: number | null;
  base_confidence: number;
  adjusted_confidence: number;
  shared_entities: unknown[];
  incidents: { id: number }[];
  evidence: Array<{ incident_id: number }>;
  counter_evidence: StoredFinding[];
  dispute?: { source?: 'RULE' | 'ANALYST' | null; rules?: string[] };
}

export function caseAgainstLink(link: LinkRecord): CaseAgainst {
  const items = findingItems(link.counter_evidence ?? [], 'rule');

  if (link.shared_entities.length === 0) {
    const sim = typeof link.similarity === 'number' ? ` (script similarity ${pct(link.similarity)})` : '';
    items.push({
      key: 'record:no-shared-identifier',
      source: 'RECORD',
      title: 'No identifier was observed in both incidents.',
      detail: `This link rests on how alike the two scripts are${sim}, not on a phone number, payment handle or account seen in both. Similar scripts are shared and copied.`,
    });
  }
  if (link.status === 'CANDIDATE_ASSOCIATION') {
    items.push({
      key: 'record:candidate-only',
      source: 'RECORD',
      title: 'This is a candidate link only.',
      detail: `The matcher proposed it at ${pct(link.adjusted_confidence)} adjusted confidence; no rule observed a match. Confidence is a prior for this link, not a probability of fraud.`,
    });
  }
  if (link.status === 'DISPUTED_ASSOCIATION') {
    const by = link.dispute?.source === 'ANALYST'
      ? 'An analyst flagged it as disputed.'
      : `A high-severity counter-evidence finding${link.dispute?.rules?.length ? ` (${link.dispute.rules.join(', ')})` : ''} disputes it.`;
    items.push({ key: 'record:disputed', source: 'RECORD', title: 'This link is currently disputed.', detail: by });
  }
  const covered = new Set(link.evidence.map(e => e.incident_id));
  const missing = link.incidents.filter(i => !covered.has(i.id));
  if (link.incidents.length >= 2 && missing.length > 0) {
    items.push({
      key: 'record:one-sided-excerpts',
      source: 'RECORD',
      title: 'The stored excerpts do not cover both incidents.',
      detail: `No source excerpt is stored for ${missing.map(i => `INC-${i.id}`).join(', ')}.`,
    });
  }
  return finish(items, (link.counter_evidence ?? []).length);
}

/** The fields of a stored campaign hypothesis this needs (CampaignDetail satisfies it). */
export interface HypothesisRecord {
  members: Array<{ incident_id: number; membership_basis: string }>;
  links: Array<{ status: string }>;
  shared_indicators: unknown[];
  counter_evidence: StoredFinding[];
}

export function caseAgainstHypothesis(h: HypothesisRecord): CaseAgainst {
  const items = findingItems(h.counter_evidence ?? [], 'rule');

  if (h.shared_indicators.length === 0) {
    items.push({
      key: 'record:no-shared-indicator',
      source: 'RECORD',
      title: 'No identifier is shared across the members.',
      detail: 'The grouping rests on script similarity alone. Similar scripts are shared and copied.',
    });
  }
  const candidates = h.members.filter(m => m.membership_basis === 'CANDIDATE');
  if (candidates.length > 0) {
    items.push({
      key: 'record:candidate-members',
      source: 'RECORD',
      title: `${candidates.length} of ${h.members.length} members joined only through candidate links.`,
      detail: `${candidates.map(m => `INC-${m.incident_id}`).join(', ')} ${candidates.length === 1 ? 'has' : 'have'} no observed identifier match to the rest.`,
    });
  }
  const disputed = h.links.filter(l => l.status === 'DISPUTED_ASSOCIATION').length;
  if (disputed > 0) {
    items.push({
      key: 'record:disputed-links',
      source: 'RECORD',
      title: `${disputed} link${disputed === 1 ? '' : 's'} inside this hypothesis ${disputed === 1 ? 'is' : 'are'} disputed.`,
      detail: 'A disputed link holds a counter-evidence finding or an analyst flag against it.',
    });
  }
  return finish(items, (h.counter_evidence ?? []).length);
}

// ---------------------------------------------------------------------------------------------
// The gate: every item opened, then a one-line reason. Only then may ACCEPT be sent.
// ---------------------------------------------------------------------------------------------

export const REASON_MIN = 8;
export const REASON_MAX = 200;

export interface GateState {
  opened: ReadonlySet<string>;
  reason: string;
}

export const emptyGate = (): GateState => ({ opened: new Set(), reason: '' });

export function openItem(state: GateState, key: string): GateState {
  if (state.opened.has(key)) return state;
  const opened = new Set(state.opened);
  opened.add(key);
  return { ...state, opened };
}

/** One line: newlines collapse to spaces, surrounding space trimmed, capped at REASON_MAX. */
export const cleanReason = (raw: string): string => raw.replace(/\s+/g, ' ').trim().slice(0, REASON_MAX);

export interface GateStatus {
  openedCount: number;
  total: number;
  allOpened: boolean;
  reasonOk: boolean;
  canAccept: boolean;
  /** What is still missing, in words, for the button hint. */
  blocker: string | null;
}

export function gateStatus(c: CaseAgainst, state: GateState): GateStatus {
  const total = c.items.length;
  const openedCount = c.items.filter(i => state.opened.has(i.key)).length;
  const allOpened = openedCount === total;
  const reasonOk = cleanReason(state.reason).length >= REASON_MIN;
  const blocker = !allOpened
    ? `Open every item first (${openedCount} of ${total} opened).`
    : !reasonOk
      ? `Write one line on why you are accepting anyway (at least ${REASON_MIN} characters).`
      : null;
  return { openedCount, total, allOpened, reasonOk, canAccept: allOpened && reasonOk, blocker };
}

/** The note stored with the ACCEPT decision, through the existing review note field. */
export function acceptNote(c: CaseAgainst, reason: string): string {
  const n = c.items.length;
  const head = n === 0
    ? 'Accepted anyway (no counter-evidence rule fired; that does not mean none exists)'
    : `Accepted anyway after opening all ${n} item${n === 1 ? '' : 's'} in the case against`;
  return `${head}: ${cleanReason(reason)}`;
}

export class AcceptBlockedError extends Error {}

/**
 * The only way the UI records Accept. Refuses (and sends nothing) unless the gate is satisfied. It sends the analyst's
 * decision, never a link status: the backend alone decides what an accepted review changes.
 */
export async function recordAccept(
  c: CaseAgainst,
  state: GateState,
  send: (decision: ReviewDecision, note: string) => Promise<void>,
): Promise<void> {
  const status = gateStatus(c, state);
  if (!status.canAccept) throw new AcceptBlockedError(status.blocker ?? 'Review steps are incomplete.');
  await send('ACCEPT', acceptNote(c, state.reason));
}
