// ── Pure map-pin helpers ──────────────────────────────────────────────────────
// Everything the map page derives from pins that doesn't need React: labels,
// image refit and legend progress (the legend itself is in mapCategories.mjs).
// Clustering and culling are left to leaflet.markercluster. Kept free of imports (and JSX) so `node --test` can
// load it directly; see frontend/test/.
//
// Pins carry 0-100 percentage coordinates (`x_percent`, `y_percent`) and a
// style string `"color:icon"` in `color`.

// Same rules as parsePinStyle in constants/pins.js (that file holds JSX, so it
// can't be imported from here).
export function parseStyle(stored) {
  if (!stored) return { color: 'blue', icon: 'location' };
  const [color, icon] = String(stored).split(':');
  return { color: color || 'blue', icon: icon || 'location' };
}

export const typeKey = (color, icon) => `${color}:${icon}`;

// The legend key of a pin ("color:icon", with the parse defaults applied).
export function pinTypeKey(pin) {
  const s = parseStyle(pin.color);
  return typeKey(s.color, s.icon);
}

// ── Disambiguate pin labels ───────────────────────────────────────────────────
// Duplicate labels get a running number: "Chest (1)", "Chest (2)". Unique
// labels are left alone. Adds `displayLabel`; the input is not mutated.
export function disambiguatePinLabels(pins) {
  const counts = {};
  pins.forEach(p => { counts[p.label] = (counts[p.label] || 0) + 1; });
  const seen = {};
  return pins.map(p => {
    if (counts[p.label] <= 1) return { ...p, displayLabel: p.label };
    seen[p.label] = (seen[p.label] || 0) + 1;
    return { ...p, displayLabel: `${p.label} (${seen[p.label]})` };
  });
}

// ── Re-fit pins from an old image to a new one ─────────────────────────────────
// Pins are stored as 0–100 percentages of the displayed image. When the image is
// replaced we keep each pin locked to the same point of the map *content* by
// scaling the old content uniformly (preserving aspect ratio) to fit centered
// inside the new image — a "contain" transform. When the aspect ratios match, the
// scale is uniform and the offsets are zero, so every percentage is unchanged
// (pins retained 100%); when they differ, the content is centered/letterboxed and
// pins move with it instead of stretching.
export function refitPins(pins, oldSize, newSize) {
  const { w: ow, h: oh } = oldSize || {};
  const { w: nw, h: nh } = newSize || {};
  if (!ow || !oh || !nw || !nh) return pins.map(p => ({ id: p.id, x_percent: p.x_percent, y_percent: p.y_percent }));
  const s = Math.min(nw / ow, nh / oh);
  const offsetX = (nw - ow * s) / 2;
  const offsetY = (nh - oh * s) / 2;
  return pins.map(p => {
    const px = (p.x_percent / 100) * ow;
    const py = (p.y_percent / 100) * oh;
    const nx = offsetX + px * s;
    const ny = offsetY + py * s;
    return {
      id: p.id,
      x_percent: Math.min(100, Math.max(0, (nx / nw) * 100)),
      y_percent: Math.min(100, Math.max(0, (ny / nh) * 100)),
    };
  });
}

// ── Legend progress ───────────────────────────────────────────────────────────
// Found / total over the trackable entries, plus a whole percentage
// (0 when there is nothing to track).
export function legendProgress(entries) {
  let found = 0, total = 0;
  for (const e of entries) {
    if (!e.trackable) continue;
    found += e.found || 0;
    total += e.count || 0;
  }
  return { found, total, percent: total ? Math.round((found / total) * 100) : 0 };
}

// 'all' | 'some' | 'none': how many of these type keys are visible.
export function visibilityState(keys, hidden) {
  let shown = 0;
  for (const k of keys) if (!hidden.has(k)) shown++;
  if (shown === 0) return 'none';
  return shown === keys.length ? 'all' : 'some';
}
