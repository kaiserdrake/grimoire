'use client';

// Modifier pills. One that matches no attribute of the build is shown greyed:
// it is listed but counts towards nothing.

import { formatModifier, matchStat } from '@/utils/buildCalc.mjs';

export default function ModList({ mods, stats, effects = [] }) {
  return (
    <>
      {mods.map((m, i) => {
        const counted = !!matchStat(stats, m);
        return (
          <span key={i} className={`build-delta tabular-nums${m.value < 0 ? ' down' : ''}${counted ? '' : ' unmatched'}`}
            title={counted ? undefined : `No attribute named ${m.stat}: not counted`}>
            {formatModifier(m)}
          </span>
        );
      })}
      {effects.map((text, i) => <span key={`e${i}`} className="build-muted">{text}</span>)}
    </>
  );
}
