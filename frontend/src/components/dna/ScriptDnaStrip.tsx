import React from 'react';
import { Dna } from 'lucide-react';
import { cssVar } from '../../theme/colors';
import {
  CANONICAL_ORDER, CREDENTIAL_INFO, DNA_STAGES, compareDna, describeDna, scriptDna,
  type DnaPattern, type DnaStageInfo,
} from './dna';

/** Background pattern per stage (drawn in the stage colour), so the strip can be read without colour. */
export function patternStyle(pattern: DnaPattern, token: string): React.CSSProperties {
  const c = cssVar(token, 0.55);
  switch (pattern) {
    case 'solid': return { background: cssVar(token, 0.28) };
    case 'diagonal': return { backgroundImage: `repeating-linear-gradient(45deg, ${c} 0 2px, transparent 2px 6px)` };
    case 'cross': return { backgroundImage: `repeating-linear-gradient(45deg, ${c} 0 1.5px, transparent 1.5px 6px), repeating-linear-gradient(-45deg, ${c} 0 1.5px, transparent 1.5px 6px)` };
    case 'dots': return { backgroundImage: `radial-gradient(${c} 1.4px, transparent 1.8px)`, backgroundSize: '6px 6px' };
    case 'horizontal': return { backgroundImage: `repeating-linear-gradient(0deg, ${c} 0 2px, transparent 2px 5px)` };
    case 'vertical': return { backgroundImage: `repeating-linear-gradient(90deg, ${c} 0 2px, transparent 2px 5px)` };
    case 'checker': return { backgroundImage: `conic-gradient(${c} 25%, transparent 0 50%, ${c} 0 75%, transparent 0)`, backgroundSize: '8px 8px' };
  }
}

const SIZES = { sm: 'w-6 h-6 text-[11px]', md: 'w-9 h-9 text-sm' } as const;

/** One stage cell: pattern + letter (+ colour). `diverges` adds a dashed outline and a marker. */
export const DnaCell: React.FC<{ info: DnaStageInfo | null; size?: 'sm' | 'md'; diverges?: boolean; title?: string }> = ({ info, size = 'md', diverges, title }) => (
  <span
    title={title ?? info?.name ?? 'no stage here'}
    className={`relative inline-flex items-center justify-center shrink-0 rounded-[4px] border bg-bg-card ${SIZES[size]} ${
      info ? '' : 'border-dashed border-border-strong'} ${diverges ? 'outline outline-2 outline-offset-1 outline-dashed outline-risk-elevated' : ''}`}
    style={info ? { borderColor: cssVar(info.token), ...patternStyle(info.pattern, info.token) } : undefined}
    aria-hidden="true"
  >
    {info ? (
      <span className="px-[3px] rounded-sm bg-bg-card/90 font-mono font-bold text-text-primary leading-none py-[1px]">{info.letter}</span>
    ) : (
      <span className="font-mono text-text-muted">·</span>
    )}
  </span>
);

interface StripProps {
  sequence: readonly string[] | null | undefined;
  credential?: boolean;
  size?: 'sm' | 'md';
  /** Show the text code (e.g. A-L-T-I-U-D) next to the strip. */
  showCode?: boolean;
  className?: string;
}

/** A compact, colour-coded strip of the playbook stages in the order they were observed. */
export const ScriptDnaStrip: React.FC<StripProps> = ({ sequence, credential = false, size = 'md', showCode = false, className = '' }) => {
  const dna = scriptDna(sequence, credential);
  return (
    <span role="img" aria-label={describeDna(dna)} title={describeDna(dna)} className={`inline-flex items-center gap-1 ${className}`}>
      {dna.strands.length === 0 && (
        <span className="text-[11px] font-mono text-text-muted">no stage</span>
      )}
      {dna.strands.map(s => <DnaCell key={s.stage} info={s} size={size} />)}
      {dna.credential && (
        <>
          <span className="text-[11px] font-mono text-text-muted px-0.5" aria-hidden="true">+</span>
          <DnaCell info={CREDENTIAL_INFO} size={size} />
        </>
      )}
      {showCode && <span className="ml-1 text-[11px] font-mono text-text-secondary" aria-hidden="true">{dna.code}</span>}
    </span>
  );
};

/** Key to the letters and patterns. */
export const DnaLegend: React.FC<{ className?: string }> = ({ className = '' }) => (
  <ul className={`flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary ${className}`} aria-label="Script DNA key">
    {[...CANONICAL_ORDER.map(s => DNA_STAGES[s]), CREDENTIAL_INFO].map(info => (
      <li key={info.letter} className="flex items-center gap-1.5">
        <DnaCell info={info} size="sm" />
        <span>{info.letter} = {info.name}</span>
      </li>
    ))}
  </ul>
);

export interface DnaSide { label: string; sequence: readonly string[] | null | undefined; credential?: boolean }

/** Two strips aligned on their shared backbone; the points where the scripts diverge are outlined and listed. */
export const DnaCompare: React.FC<{ a: DnaSide; b: DnaSide; size?: 'sm' | 'md' }> = ({ a, b, size = 'md' }) => {
  const da = scriptDna(a.sequence, a.credential);
  const db = scriptDna(b.sequence, b.credential);
  const cmp = compareDna(da, db, a.label, b.label);
  const row = (label: string, side: 'a' | 'b', credential: boolean) => (
    <div className="flex items-center gap-1" role="row">
      <span role="rowheader" className="w-20 shrink-0 text-[11px] font-mono text-text-secondary truncate" title={label}>{label}</span>
      {cmp.columns.map((c, i) => {
        const info = side === 'a' ? c.a : c.b;
        return (
          <span role="cell" key={i} aria-label={`${info ? info.name : 'no stage'}${c.same ? '' : ' (differs)'}`}>
            <DnaCell info={info} size={size} diverges={!c.same} title={`${info ? info.name : 'no stage at this point'}${c.same ? '' : ': scripts differ here'}`} />
          </span>
        );
      })}
      <span role="cell" aria-label={credential ? 'credential request' : 'no credential request'} className="flex items-center gap-1">
        <span className="text-[11px] font-mono text-text-muted px-0.5" aria-hidden="true">+</span>
        <DnaCell info={credential ? CREDENTIAL_INFO : null} size={size} diverges={cmp.credentialDiffers} />
      </span>
    </div>
  );
  return (
    <figure className="space-y-1.5">
      <div role="table" aria-label={`Script DNA of ${a.label} and ${b.label}, aligned`} className="space-y-1 overflow-x-auto pb-1">
        {row(a.label, 'a', da.credential)}
        {row(b.label, 'b', db.credential)}
      </div>
      <figcaption className="text-[11px] leading-snug text-text-secondary">
        <span className={`font-mono font-semibold ${cmp.identical ? 'text-accent-secondary' : 'text-risk-elevated'}`}>
          {cmp.identical ? 'Same script structure. ' : `${cmp.divergences + (cmp.credentialDiffers ? 1 : 0)} point${cmp.divergences + (cmp.credentialDiffers ? 1 : 0) === 1 ? '' : 's'} of divergence (dashed outline). `}
        </span>
        {cmp.summary}
      </figcaption>
    </figure>
  );
};

/** Section heading with the DNA icon, used on the incident, campaign and inspector views. */
export const DnaHeading: React.FC<{ as?: 'h2' | 'h3' | 'h4'; children?: React.ReactNode }> = ({ as: Tag = 'h3', children }) => (
  <Tag className="text-xs font-semibold text-text-secondary uppercase tracking-wider flex items-center gap-1.5">
    <Dna className="w-3.5 h-3.5 text-accent-primary" aria-hidden="true" />
    {children ?? 'Script DNA'}
  </Tag>
);
