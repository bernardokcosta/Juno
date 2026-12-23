import { memo, type CSSProperties } from 'react';

const STARS = [0, 1, 2];

/**
 * Stars circling a numb head and the thought bubble of a forgetful one. Always
 * mounted: the seat's own state class fades them in and out.
 */
export const JunoAuras = memo(function JunoAuras() {
  return <>
    <span className="juno-aura juno-aura-dizzy" aria-hidden="true">
      <span className="juno-dizzy-ring" />
      {STARS.map(i => <span key={i} className="juno-dizzy-star" style={{ '--juno-star': i } as CSSProperties}><i /></span>)}
    </span>
    <span className="juno-aura juno-aura-forgetful" aria-hidden="true">
      <svg viewBox="0 0 48 44">
        <circle cx="6" cy="40" r="2.4" /><circle cx="12" cy="34" r="3.6" />
        <path d="M17 30a8 8 0 0 1-2.5-15.4A9.5 9.5 0 0 1 28 7.2a9 9 0 0 1 13.3 6.8A7.8 7.8 0 0 1 39.5 29.2 8 8 0 0 1 28 31.5a8 8 0 0 1-11-1.5Z" />
        <text x="28.5" y="26" textAnchor="middle">?</text>
      </svg>
    </span>
  </>;
});
