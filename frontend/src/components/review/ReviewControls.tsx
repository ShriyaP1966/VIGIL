import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, ChevronDown, ChevronRight, Lock, Scale, X } from 'lucide-react';
import type { ReviewDecision } from '../../types';
import {
  AcceptBlockedError, REASON_MAX, emptyGate, gateStatus, openItem, recordAccept, type CaseAgainst, type CaseItem, type GateState,
} from './devils_advocate';
import { SEVERITY_LABEL, severityTone } from '../counterevidence/finding_view';

interface ReviewHistoryEntry {
  id: number;
  decision: string;
  note?: string | null;
  previous_status: string;
  new_status: string;
  created_at: string;
}

interface ReviewControlsProps {
  /** What is being reviewed, for labels: "link" or "hypothesis". */
  subject: 'link' | 'hypothesis';
  state: string;                       // UNREVIEWED | ACCEPTED | REJECTED | FLAGGED
  history: ReviewHistoryEntry[];
  canReview: boolean;                  // false in the hosted static demo
  /** The devil's advocate review shown before Accept, built from stored records only. */
  caseAgainst: CaseAgainst;
  onReview: (decision: ReviewDecision, note: string) => Promise<void>;
}

const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase();

/** One item of the case against. Opening it is what counts as having read it. */
const CaseRow: React.FC<{ item: CaseItem; open: boolean; seen: boolean; onToggle: () => void }> = ({ item, open, seen, onToggle }) => (
  <li className="border border-border-subtle rounded bg-bg-main">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="w-full flex items-start gap-2 p-2 text-left text-xs text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary rounded"
    >
      {open ? <ChevronDown className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />}
      <span className="flex-1 min-w-0 break-words">{item.title}</span>
      {item.severity ? (
        <span className={`shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border ${severityTone(item.severity)}`}>{SEVERITY_LABEL[item.severity]}</span>
      ) : (
        <span className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border border-border-subtle text-text-secondary">on record</span>
      )}
      <span className={`shrink-0 text-[10px] font-mono ${seen ? 'text-accent-secondary' : 'text-text-muted'}`}>{seen ? 'opened' : 'not opened'}</span>
    </button>
    {open && (
      <div className="px-2 pb-2 pl-7 text-[11px] text-text-secondary space-y-1">
        <p className="break-words">{item.detail}</p>
        <p className="font-mono text-text-muted">
          {item.source === 'RULE' ? `Counter-evidence rule ${item.ruleId}` : 'From the stored record'}
        </p>
      </div>
    )}
  </li>
);

/** "The case against this": the devil's advocate list. Read-only when no gate is attached (hosted demo). */
const CaseAgainstPanel: React.FC<{
  subject: 'link' | 'hypothesis';
  c: CaseAgainst;
  gate: GateState | null;
  onOpen: (key: string) => void;
}> = ({ subject, c, gate, onOpen }) => {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (key: string) => {
    const next = new Set(expanded);
    if (next.has(key)) next.delete(key); else { next.add(key); onOpen(key); }
    setExpanded(next);
  };
  return (
    <div data-testid="case-against" className="space-y-2">
      <h5 className="flex items-center gap-1.5 text-xs font-semibold text-text-primary uppercase tracking-wider">
        <Scale className="w-3.5 h-3.5 text-risk-elevated" aria-hidden="true" /> The case against this
      </h5>
      <p className="text-[11px] text-text-muted">
        Everything recorded against this {subject}: counter-evidence findings and facts from its own record. Nothing here is added by guesswork.
      </p>
      {c.items.length > 0 && (
        <ul className="space-y-1.5">
          {c.items.map(item => (
            <CaseRow key={item.key} item={item} open={expanded.has(item.key)} seen={gate ? gate.opened.has(item.key) : expanded.has(item.key)} onToggle={() => toggle(item.key)} />
          ))}
        </ul>
      )}
      {c.noRuleText && (
        <p className="text-[11px] text-text-secondary bg-bg-main border border-dashed border-border-strong rounded p-2">{c.noRuleText}</p>
      )}
    </div>
  );
};

/**
 * Analyst Accept / Reject / Flag. Accept first opens the devil's advocate review: every item in the case against must
 * be opened, then a one-line reason is required, and that reason is saved as the review note. Notes are stored, so
 * secrets are removed server-side.
 */
export const ReviewControls: React.FC<ReviewControlsProps> = ({ subject, state, history, canReview, caseAgainst, onReview }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [gate, setGate] = useState<GateState>(emptyGate);

  // A different link or hypothesis starts a fresh review.
  const caseKey = caseAgainst.items.map(i => i.key).join('|');
  useEffect(() => { setAccepting(false); setGate(emptyGate()); setError(null); }, [caseKey, subject]);

  const status = gateStatus(caseAgainst, gate);

  const submit = async (decision: ReviewDecision) => {
    setBusy(true);
    setError(null);
    try {
      await onReview(decision, note);
      setNote('');
    } catch (e: any) {
      setError(e?.message || 'Could not save the review.');
    } finally {
      setBusy(false);
    }
  };

  const confirmAccept = async () => {
    setBusy(true);
    setError(null);
    try {
      await recordAccept(caseAgainst, gate, onReview);
      setAccepting(false);
      setGate(emptyGate());
    } catch (e: any) {
      setError(e instanceof AcceptBlockedError ? e.message : (e?.message || 'Could not save the review.'));
    } finally {
      setBusy(false);
    }
  };

  const btn = 'flex items-center justify-center gap-1 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary border';

  return (
    <section aria-label="Analyst review" className="space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <h4 className="font-semibold text-text-muted uppercase tracking-wider">Analyst review</h4>
        <span className="font-mono text-text-secondary">{state === 'UNREVIEWED' ? 'not reviewed yet' : pretty(state)}</span>
      </div>

      {history.length > 0 && (
        <ol className="space-y-1.5">
          {history.map(h => (
            <li key={h.id} className="text-[11px] bg-bg-main border border-border-subtle rounded p-2 text-text-secondary">
              <span className="font-mono text-text-primary">{h.decision.toLowerCase()}</span>{' '}
              <span className="text-text-muted">({pretty(h.previous_status)} → {pretty(h.new_status)})</span>
              {h.note && <p className="mt-0.5 italic break-words">“{h.note}”</p>}
            </li>
          ))}
        </ol>
      )}

      {canReview ? (
        accepting ? (
          <div className="space-y-2.5 border border-risk-elevated/40 rounded-md p-2.5 bg-risk-elevated/5">
            <CaseAgainstPanel subject={subject} c={caseAgainst} gate={gate} onOpen={key => setGate(g => openItem(g, key))} />
            {status.total > 0 && (
              <p className="text-[11px] font-mono text-text-secondary">{status.openedCount} of {status.total} opened</p>
            )}
            <label className="block text-[11px] text-text-muted">
              Why I'm accepting anyway (one line, required)
              <input
                type="text"
                value={gate.reason}
                disabled={!status.allOpened}
                onChange={e => setGate(g => ({ ...g, reason: e.target.value }))}
                maxLength={REASON_MAX}
                placeholder={status.allOpened ? 'Do not paste OTPs, passwords or card numbers.' : 'Open every item above first.'}
                className="mt-1 w-full bg-bg-main border border-border-strong rounded p-2 text-xs text-text-primary disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:border-accent-primary"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy || !status.canAccept} onClick={() => void confirmAccept()}
                      aria-describedby="accept-blocker"
                      className={`${btn} bg-accent-secondary/20 hover:bg-accent-secondary/30 text-accent-secondary border-accent-secondary/40`}>
                {status.canAccept ? <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" /> : <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                Record acceptance
              </button>
              <button type="button" disabled={busy} onClick={() => { setAccepting(false); setGate(emptyGate()); }}
                      className={`${btn} bg-bg-main hover:bg-bg-elevated text-text-secondary border-border-strong`}>
                Cancel
              </button>
            </div>
            <p id="accept-blocker" className="text-[10px] text-text-muted">
              {status.blocker ?? 'Your reason is saved as the review note.'}
            </p>
          </div>
        ) : (
          <>
            <label className="block text-[11px] text-text-muted">
              Note (optional)
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="Why? Do not paste OTPs, passwords or card numbers."
                className="mt-1 w-full bg-bg-main border border-border-strong rounded p-2 text-xs text-text-primary focus:outline-none focus:border-accent-primary"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" disabled={busy} onClick={() => { setError(null); setAccepting(true); }}
                      className={`${btn} bg-accent-secondary/20 hover:bg-accent-secondary/30 text-accent-secondary border-accent-secondary/40`}>
                <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" /> Accept…
              </button>
              <button type="button" disabled={busy} onClick={() => void submit('FLAG')}
                      className={`${btn} bg-risk-elevated/20 hover:bg-risk-elevated/30 text-risk-elevated border-risk-elevated/40`}>
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> Flag
              </button>
              <button type="button" disabled={busy} onClick={() => void submit('REJECT')}
                      className={`${btn} bg-risk-critical/20 hover:bg-risk-critical/30 text-risk-critical border-risk-critical/40`}>
                <X className="w-3.5 h-3.5" aria-hidden="true" /> Reject
              </button>
            </div>
            <p className="text-[10px] text-text-muted">
              Accept first shows the case against this {subject}. Accepting records your decision; it does not turn a {subject} into a proven fact.
            </p>
          </>
        )
      ) : (
        <>
          <CaseAgainstPanel subject={subject} c={caseAgainst} gate={null} onOpen={() => {}} />
          <p className="text-[11px] text-text-muted bg-bg-main border border-border-subtle rounded p-2">
            Reviews are saved by the live backend. The hosted demo shows precomputed data only, so review is read-only here.
          </p>
        </>
      )}
      {error && <p role="alert" className="text-[11px] text-risk-critical">{error}</p>}
    </section>
  );
};
