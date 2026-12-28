'use client';

// The fill of a skill node: none, one of the map pin colours, or an element.
// Elements carry their name on the swatch, so colour is never the only cue.
//   value      the node's own choice: '' (the default), NO_FILL or a fill
//   fallback   the data note's colour for the skill, which '' means

import { COLOR_FILLS, ELEMENT_FILLS, NO_FILL } from '@/utils/buildCalc.mjs';

export const fillName = (fill) => (fill ? fill[0].toUpperCase() + fill.slice(1) : '');

/** The CSS variables a node or swatch of this fill is painted with. */
export const fillStyle = (fill) => (fill ? {
  '--node-fill': `var(--${COLOR_FILLS.includes(fill) ? 'color-pin' : 'build-fill'}-${fill})`,
  // The outline that keeps a fill visible where it is close to the background.
  '--node-edge': `var(--build-edge-${fill}, var(--node-fill))`,
} : {});

export default function FillPicker({ value, fallback, onChange }) {
  return (
    <>
      <div className="build-swatches" role="group" aria-label="Fill colour">
        <span className="build-muted">Fill</span>
        <button type="button" className="build-swatch none" aria-label="No fill" title="No fill"
          aria-pressed={value === NO_FILL || (!value && !fallback)} onClick={() => onChange(fallback ? NO_FILL : '')} />
        {fallback && (
          <button type="button" className="build-element" aria-pressed={!value} style={fillStyle(fallback)}
            title="The colour in the data note" onClick={() => onChange('')}>
            <span className="build-swatch" aria-hidden="true" />Default ({fillName(fallback)})
          </button>
        )}
        {COLOR_FILLS.map((c) => (
          <button key={c} type="button" className="build-swatch" aria-label={`Fill ${c}`} title={fillName(c)}
            aria-pressed={value === c} style={fillStyle(c)} onClick={() => onChange(c)} />
        ))}
      </div>
      <div className="build-swatches" role="group" aria-label="Element fill">
        {ELEMENT_FILLS.map((c) => (
          <button key={c} type="button" className="build-element" aria-label={`Fill ${c}`}
            aria-pressed={value === c} style={fillStyle(c)} onClick={() => onChange(c)}>
            <span className="build-swatch" aria-hidden="true" />{fillName(c)}
          </button>
        ))}
      </div>
    </>
  );
}
