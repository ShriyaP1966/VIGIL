import React, { useEffect, useState } from 'react';
import { apiClient } from '../../services/api/client';
import { DnaCompare, DnaHeading, type DnaSide } from './ScriptDnaStrip';

const code = (id: number) => `INC-${String(id).padStart(4, '0')}`;

/** Script DNA of the two incidents a link joins, aligned, with the divergence points marked. Reads the stored
 *  stage sequences through the normal API, so it works on the live backend and in the hosted static demo. */
export const LinkDna: React.FC<{ incidentIds: number[] }> = ({ incidentIds }) => {
  const [sides, setSides] = useState<DnaSide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = incidentIds.join(',');

  useEffect(() => {
    let cancelled = false;
    setSides(null);
    setError(null);
    Promise.all(incidentIds.slice(0, 2).map(id => apiClient.getIncident(id)))
      .then(list => {
        if (cancelled) return;
        setSides(list.map(inc => ({
          label: code(inc.id),
          sequence: Array.isArray(inc.analysis?.fingerprint?.stage_sequence) ? inc.analysis!.fingerprint.stage_sequence : [],
          credential: Boolean(inc.analysis?.fingerprint?.credential_requested),
        })));
      })
      .catch((e: any) => { if (!cancelled) setError(e?.message || 'Could not load the two scripts.'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (incidentIds.length < 2) return null;
  return (
    <section aria-label="Script DNA of both incidents" className="space-y-2">
      <DnaHeading as="h4">Script DNA, side by side</DnaHeading>
      {error ? (
        <p role="alert" className="text-[11px] text-risk-critical">{error}</p>
      ) : !sides ? (
        <p role="status" className="text-[11px] font-mono text-text-secondary">Loading both scripts…</p>
      ) : (
        <DnaCompare a={sides[0]} b={sides[1]} size="sm" />
      )}
    </section>
  );
};
