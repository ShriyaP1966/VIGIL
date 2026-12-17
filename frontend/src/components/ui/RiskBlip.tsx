import React from 'react';
import type { RiskBand } from '../../types';
import { BAND_TEXT } from '../../pages/simulation_view';

/** Radar-style blip in the risk band's colour. Decorative: the band is always written next to it in text.
 *  High and critical blips echo (the echo stops under prefers-reduced-motion). */
export const RiskBlip: React.FC<{ band: RiskBand | string | undefined; className?: string }> = ({ band, className = '' }) => {
  const b = (band ?? 'LOW') as RiskBand;
  const live = b === 'HIGH' || b === 'CRITICAL';
  return <span className={`vg-blip ${live ? 'vg-blip-live' : ''} ${BAND_TEXT[b] ?? 'text-risk-low'} ${className}`} aria-hidden="true" />;
};
