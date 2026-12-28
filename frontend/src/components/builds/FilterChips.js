'use client';

// A sideways-scrolling row of toggles: [{ key, label, pressed, toggle, fill? }].

import { fillStyle } from '@/components/builds/FillPicker';

export default function FilterChips({ label, chips }) {
  if (!chips.length) return null;
  return (
    <div className="build-filter-chips" role="group" aria-label={label}>
      {chips.map((chip) => (
        <button type="button" key={chip.key} className="build-filter-chip" aria-pressed={chip.pressed}
          // The search field keeps the focus, and a phone its keyboard.
          onMouseDown={(e) => e.preventDefault()} onClick={chip.toggle}>
          {chip.fill && <span className="build-swatch build-book-dot" style={fillStyle(chip.fill)} aria-hidden="true" />}
          {chip.label}
        </button>
      ))}
    </div>
  );
}
