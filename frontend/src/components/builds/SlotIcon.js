// Icons for the usual equipment slot types. Drawn for this app (no icon set, so
// no licence or attribution to carry), in the stroke style of the rest.

import { slotKind } from '@/utils/buildCalc.mjs';

const SHAPES = {
  weapon: <path d="M20 4v4l-9.5 9.5-4-4L16 4zM4.5 11.5l8 8M8.5 15.5 4 20M13 11l4-4" />,
  shield: <path d="M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6zM12 7v10M8 11h8" />,
  headgear: <path d="M5 15v-3a7 7 0 0 1 14 0v3M3 15h18v4H3zM12 5V3M12 10v5" />,
  armor: <path d="M8 3 3.500 6 5 11l2-.5V21h10V10.500l2 .5 1.500-5L16 3c-.5 2-2 3-4 3S8.500 5 8 3zM12 10v7" />,
  gloves: <path d="M8 21v-5l-3.500-4.500c-1-1.500 1-3 2.300-1.700L8 11V7a4.500 4.500 0 0 1 9 0v9l-1 2v3zM8 18h8M11 7v4M14 7v4" />,
  boots: <path d="M7 3h7v9l4.500 2.500c1.500.8 2 2 2 3.500v3H7zM7 17h13.500M7 7h7" />,
  ring: <path d="M12 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM9 6l3-3 3 3-3 3z" />,
  amulet: <path d="M5 3c0 5.500 3.500 9 7 9s7-3.500 7-9M12 12l4 4.500-4 4.500-4-4.500z" />,
  generic: <path d="M9 8 7 4h10l-2 4zM9 8c-3 2-5 5.500-5 8.500C4 20 7 21 12 21s8-1 8-4.500c0-3-2-6.500-5-8.500" />,
};

export default function SlotIcon({ type }) {
  const kind = slotKind(type);
  return (
    <svg className="build-slot-icon" data-kind={kind} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {SHAPES[kind]}
    </svg>
  );
}
