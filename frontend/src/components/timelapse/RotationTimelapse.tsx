import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ChevronFirst, ChevronLast, Clapperboard, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { apiClient } from '../../services/api/client';
import { ScriptDnaStrip } from '../dna/ScriptDnaStrip';
import { EDGE_COLORS, EDGE_DASH } from '../graph/graph_layout';
import { cssVar } from '../../theme/colors';
import {
  TIMELAPSE_LEVELS, buildTimelapse, describeStep, initialPlay, playReducer, stepIntervalMs, type Frame, type LinkState,
  type Timelapse,
} from './timelapse';

const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary';

function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

const STATUS_TEXT: Record<string, string> = {
  OBSERVED_MATCH: 'observed match', CANDIDATE_ASSOCIATION: 'candidate association', DISPUTED_ASSOCIATION: 'disputed association',
  NONE: 'no link',
};
const STATUS_TONE: Record<string, string> = {
  OBSERVED_MATCH: 'text-accent-primary', CANDIDATE_ASSOCIATION: 'text-risk-elevated', DISPUTED_ASSOCIATION: 'text-risk-critical',
  NONE: 'text-text-muted',
};
const statusText = (s: LinkState) => STATUS_TEXT[s] ?? s.replace(/_/g, ' ').toLowerCase();

/** The same line styles as the Intelligence Graph: solid, dashed, dotted; a faint short stub for "no link". */
const LineSwatch: React.FC<{ status: LinkState }> = ({ status }) => {
  const none = status === 'NONE';
  const color = none ? cssVar('text-muted') : (EDGE_COLORS as Record<string, string>)[status] ?? cssVar('text-muted');
  const dash = none ? '1 6' : (EDGE_DASH as Record<string, string>)[status];
  return (
    <svg width="34" height="10" aria-hidden="true" className="shrink-0">
      <line x1="2" y1="5" x2="32" y2="5" stroke={color} strokeWidth={none ? 1.5 : 2.5} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
  );
};

const btn = `inline-flex items-center justify-center gap-1.5 rounded-md border border-border-strong px-2.5 py-1.5 text-xs font-semibold text-text-primary hover:bg-bg-elevated disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`;

/**
 * Rotation time-lapse: the scenario replayed at each rotation level, stepped through like frames. Script DNA stays
 * pinned while the shared identifiers and link states change. Every value comes from a stored or live scenario run.
 */
export const RotationTimelapse: React.FC<{ scenario: string; title: string }> = ({ scenario, title }) => {
  const [timelapse, setTimelapse] = useState<Timelapse | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [play, dispatch] = useReducer(playReducer, initialPlay(0));
  const reducedMotion = useReducedMotion();
  const request = useRef(0);

  // A different scenario starts over.
  useEffect(() => { request.current += 1; setTimelapse(null); setLoaded(0); setLoading(false); setError(null); dispatch({ type: 'reset', count: 0 }); }, [scenario]);

  const build = useCallback(async () => {
    const id = ++request.current;
    setLoading(true); setError(null); setLoaded(0);
    try {
      const frames: Frame[] = [];
      for (const rotation of TIMELAPSE_LEVELS) {               // one after another: each live replay takes about a second
        const run = await apiClient.runScenario(scenario, rotation);
        if (id !== request.current) return;
        frames.push({ rotation, run });
        setLoaded(frames.length);
      }
      const t = buildTimelapse(frames);
      setTimelapse(t);
      dispatch({ type: 'reset', count: t.steps.length });
    } catch (e: any) {
      if (id === request.current) setError(e?.message || 'The time-lapse could not be built.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [scenario]);

  // Playback timer: one step per interval while playing.
  useEffect(() => {
    if (!play.playing) return;
    const t = setTimeout(() => dispatch({ type: 'tick' }), stepIntervalMs(reducedMotion));
    return () => clearTimeout(t);
  }, [play.playing, play.index, reducedMotion]);

  const step = timelapse?.steps[play.index] ?? null;
  const sentence = useMemo(() => (timelapse ? describeStep(timelapse, play.index) : ''), [timelapse, play.index]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!timelapse) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT') return;                    // the scrubber handles its own arrow keys
    if (e.key === 'k' || e.key === 'K') { e.preventDefault(); dispatch({ type: 'toggle' }); }
    else if (e.key === 'ArrowRight' || e.key === '.') { e.preventDefault(); dispatch({ type: 'next' }); }
    else if (e.key === 'ArrowLeft' || e.key === ',') { e.preventDefault(); dispatch({ type: 'prev' }); }
    else if (e.key === 'Home') { e.preventDefault(); dispatch({ type: 'first' }); }
    else if (e.key === 'End') { e.preventDefault(); dispatch({ type: 'last' }); }
  };

  return (
    <section aria-labelledby="tl-heading" data-testid="rotation-timelapse" onKeyDown={onKeyDown}
             className="bg-bg-card border border-border-subtle rounded-lg p-5 space-y-4">
      <div>
        <h3 id="tl-heading" className="text-sm font-semibold text-text-primary flex items-center gap-2">
          <Clapperboard className="w-4 h-4 text-accent-secondary" aria-hidden="true" /> Rotation time-lapse
        </h3>
        <p className="text-xs text-text-secondary mt-1">
          "{title}" replayed at each rotation level, from 0 (identifiers never replaced) to 1 (always replaced), as if the scammers
          swapped more of their phone numbers, payment handles and links each time. Each step is a separate synthetic replay, not one
          campaign followed through real time. The Script DNA strip stays pinned: watch the shared identifiers and the links change
          around a script that stays the same.
        </p>
      </div>

      {!timelapse && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void build()} disabled={loading}
                  className={`inline-flex items-center gap-2 bg-accent-primary hover:bg-accent-primary/90 text-bg-main font-semibold px-4 py-2 rounded-md text-sm disabled:opacity-50 ${focusRing}`}>
            <Clapperboard className="w-4 h-4" aria-hidden="true" />
            {loading ? `Replaying step ${Math.min(loaded + 1, TIMELAPSE_LEVELS.length)} of ${TIMELAPSE_LEVELS.length}…` : `Build the time-lapse (${TIMELAPSE_LEVELS.length} replays)`}
          </button>
          {error && <p role="alert" className="text-xs text-risk-critical">{error}</p>}
        </div>
      )}

      {timelapse && step && (
        <>
          {/* Controls */}
          <div className="space-y-2" role="group" aria-label="Time-lapse controls">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btn} onClick={() => dispatch({ type: 'first' })} disabled={play.index === 0} aria-label="First step">
                <ChevronFirst className="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" className={btn} onClick={() => dispatch({ type: 'prev' })} disabled={play.index === 0} aria-label="Previous step">
                <SkipBack className="w-4 h-4" aria-hidden="true" /> Back
              </button>
              <button type="button" className={`${btn} min-w-[5.5rem]`} onClick={() => dispatch({ type: 'toggle' })}
                      aria-label={play.playing ? 'Pause the time-lapse' : 'Play the time-lapse'}>
                {play.playing ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
                {play.playing ? 'Pause' : 'Play'}
              </button>
              <button type="button" className={btn} onClick={() => dispatch({ type: 'next' })} disabled={play.index >= play.count - 1} aria-label="Next step">
                Step <SkipForward className="w-4 h-4" aria-hidden="true" />
              </button>
              <button type="button" className={btn} onClick={() => dispatch({ type: 'last' })} disabled={play.index >= play.count - 1} aria-label="Last step">
                <ChevronLast className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="text-[11px] font-mono text-text-secondary ml-1">step {play.index + 1} / {play.count} · rotation {step.label}</span>
            </div>
            <label htmlFor="tl-scrubber" className="sr-only">Time-lapse step</label>
            <input
              id="tl-scrubber" type="range" min={0} max={play.count - 1} step={1} value={play.index}
              onChange={e => dispatch({ type: 'seek', index: Number(e.target.value) })}
              aria-valuetext={sentence}
              className={`w-full accent-accent-primary ${focusRing}`}
            />
            <div className="flex justify-between text-[10px] font-mono text-text-muted" aria-hidden="true">
              {timelapse.steps.map(s => (
                <span key={s.index} className={s.index === play.index ? 'text-text-primary font-bold' : ''}>{s.label}</span>
              ))}
            </div>
            <p className="text-[10px] text-text-muted">
              Keys: Tab to the controls, or use the slider's arrow keys; inside this panel K plays or pauses, ← and → step, Home and End jump.
            </p>
            <p aria-live={play.playing ? 'off' : 'polite'} className="text-xs text-text-secondary">{sentence}</p>
          </div>

          <div key={play.index} className="vg-step-in grid gap-4 2xl:grid-cols-2">
            {/* Pinned Script DNA */}
            <div className="space-y-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Script DNA (pinned)</h4>
              <ul className="space-y-2">
                {timelapse.incidents.map(id => {
                  const here = step.dna.find(d => d.incident === id)!;
                  return (
                    <li key={id} className="text-xs bg-bg-main border border-border-subtle rounded-md p-2 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-text-muted w-16 shrink-0">{id}</span>
                        <ScriptDnaStrip sequence={timelapse.reference[id].sequence} size="sm" showCode />
                      </div>
                      {here.sameAsReference ? (
                        <p className="text-[11px] text-text-muted pl-[4.5rem]">✓ same stages at this step</p>
                      ) : (
                        <div className="pl-[4.5rem] space-y-1">
                          <div className="inline-flex items-center gap-2 rounded border border-dashed border-risk-elevated p-1">
                            <ScriptDnaStrip sequence={here.sequence} size="sm" showCode />
                          </div>
                          <p className="text-[11px] text-risk-elevated">
                            Differs at this step: this replay's synthetic text holds {here.code === 'none' ? 'no stage' : here.code}, not {timelapse.reference[id].code}.
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="text-[11px] text-text-muted">
                {timelapse.dnaConstant
                  ? 'The stages are the same at every step: only the identifiers change.'
                  : `The pinned strip is each incident's most frequent stages across the ${timelapse.steps.length} steps. At ${timelapse.dnaDifferentAt.length} step${timelapse.dnaDifferentAt.length === 1 ? '' : 's'} a replay drew a different synthetic text; those differences are outlined, not hidden.`}
                {' '}Script DNA describes a script family; it does not identify who ran a script.
              </p>
            </div>

            <div className="space-y-4">
              {/* Shared identifiers */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Shared identifiers at this step</h4>
                {step.identifiers.length === 0 && step.disappeared.length === 0 ? (
                  <p className="text-xs text-text-muted">No identifier is shared by two incidents.</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {step.identifiers.map(x => (
                      <li key={x} className="text-[11px] font-mono rounded border border-border-strong bg-bg-main px-1.5 py-0.5 text-text-primary break-all">
                        {x}{step.appeared.includes(x) && <span className="ml-1 font-sans font-semibold text-accent-primary">+ new</span>}
                      </li>
                    ))}
                    {step.disappeared.map(x => (
                      <li key={`gone-${x}`} className="text-[11px] font-mono rounded border border-dashed border-border-subtle px-1.5 py-0.5 text-text-muted break-all">
                        <span className="line-through">{x}</span><span className="ml-1 font-sans">no longer shared</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Links */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Links at this step</h4>
                <ul className="space-y-1.5">
                  {step.pairs.map(p => (
                    <li key={p.key} className="flex items-start gap-2 text-xs text-text-secondary">
                      <LineSwatch status={p.status} />
                      <span className="min-w-0 break-words">
                        <span className="font-mono">{p.a}</span> ↔ <span className="font-mono">{p.b}</span>{' '}
                        <span className={`font-semibold ${STATUS_TONE[p.status] ?? 'text-text-muted'}`}>{statusText(p.status)}</span>
                        {p.confidence !== null && <span className="text-text-muted"> · confidence {p.confidence}</span>}
                        {p.changed && p.previous && <span className="text-text-primary"> · was {statusText(p.previous)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-text-muted">
                  Solid = an identifier observed in both incidents; dashed = a similar script with no shared identifier; dotted = disputed. A link is not proof of one campaign.
                </p>
              </div>

              <dl className="grid grid-cols-4 gap-2 text-center">
                {([['Observed', step.summary.observed_links], ['Candidate', step.summary.candidate_links],
                   ['Disputed', step.summary.disputed_links], ['Hypotheses', step.summary.hypotheses]] as const).map(([k, n]) => (
                  <div key={k} className="bg-bg-main border border-border-subtle rounded p-1.5">
                    <dt className="text-[10px] text-text-muted">{k}</dt>
                    <dd className="font-mono font-bold text-text-primary">{n}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
