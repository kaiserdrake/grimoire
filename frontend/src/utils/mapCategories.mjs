// ── Pure map-category helpers ─────────────────────────────────────────────────
// Everything the map page, Settings and the map components derive from the
// game's pin types ("categories") that doesn't need React or Leaflet: legend
// keys, the legend, hidden-set and quick-add migration, icon URL safety, the
// Track-toggle plan, search matching and reorder. Imports only ./mapPins.mjs so
// `node --test` can load it directly; see frontend/test/.
//
// Keys: a pin with a category is `c:<categoryId>`; one without is
// `u:<color:icon>` (style with the parseStyle defaults applied).
//
// A category (API shape): { id, game_id, label, group_name, color, icon,
// icon_url, icon_src?, trackable, min_zoom, sort_order, pin_count, found_count }.
// `icon` is a built-in id or `att:<attachmentId>`; `icon_src` is the vetted
// absolute image URL added by withIconSrc (or null).

import { parseStyle, typeKey } from './mapPins.mjs';

// Keep in sync with constants/pins.js (JSX, so it can't be imported here) and
// with backend/src/mapCategories.js. test/mapCategories.test.mjs checks this one.
export const PIN_COLORS = ['blue', 'red', 'green', 'yellow', 'purple', 'orange'];
export const PIN_TYPE_IDS = ['treasure', 'quest', 'exclamation', 'question', 'battle', 'location'];

export const OTHER_GROUP = 'Other';
export const UNCATEGORISED = 'Uncategorised';

const FALLBACK_ICON = 'location';

// ── Style and ids ─────────────────────────────────────────────────────────────
// The stored pin `color` of a categorised pin. An image icon draws as the
// built-in location pin everywhere that can't show the image.
export function styleString({ color, icon }) {
  const i = String(icon ?? '');
  return i.startsWith('att:') ? `${color}:${FALLBACK_ICON}` : `${color}:${i}`;
}

// 'att:12' -> 12; anything else (built-in ids, 'att:0', 'att:01', junk) -> null.
export function iconAttachmentId(icon) {
  const m = /^att:([1-9]\d{0,8})$/.exec(String(icon ?? ''));
  return m ? Number(m[1]) : null;
}

const asMap = (c) => {
  if (c instanceof Map) return c;
  if (Array.isArray(c)) return new Map(c.map(x => [x.id, x]));
  return new Map(Object.entries(c || {}).map(([k, v]) => [Number(k), v]));
};

const catIdOf = (pin) => {
  const v = pin?.category_id ?? pin?.categoryId;
  return v === null || v === undefined || v === '' ? null : Number(v);
};

const bySortOrder = (categories) =>
  [...(Array.isArray(categories) ? categories : [])].sort(
    (a, b) => (a.sort_order - b.sort_order) || (a.id - b.id)
  );

// `c:<id>` when the pin has a category, else `u:<color:icon>`. With
// `categoriesById` (Map, array or object), an id that isn't in it (a stale
// pin) counts as uncategorised.
export function legendKeyOf(pin, categoriesById) {
  const id = catIdOf(pin);
  if (id !== null && (!categoriesById || asMap(categoriesById).has(id))) return `c:${id}`;
  const s = parseStyle(pin?.color);
  return `u:${typeKey(s.color, s.icon)}`;
}

// Adds legendKey, categoryId (null when uncategorised or unknown) and iconSrc
// (the category's vetted image URL for an `att:` icon, else null). Pure.
export function decoratePins(pins, categoriesById) {
  const cats = asMap(categoriesById);
  return (pins || []).map(p => {
    const id = catIdOf(p);
    const cat = id !== null ? cats.get(id) : undefined;
    return {
      ...p,
      legendKey: legendKeyOf(p, cats),
      categoryId: cat ? cat.id : null,
      iconSrc: cat && iconAttachmentId(cat.icon) !== null ? (cat.icon_src || null) : null,
    };
  });
}

// ── Icon URL safety ───────────────────────────────────────────────────────────
const ICON_PATH_RE = /^\/uploads\/games\/\d+\/icons\/[A-Za-z0-9-]+\.(png|jpe?g|gif|webp)$/;

// True only for an absolute http(s) URL, without credentials, query or hash,
// whose path is a stored icon. The raw string must also be free of quotes,
// angle brackets, backticks, backslashes, whitespace and control characters, so
// it can be put in an attribute without surprises (use escapeAttr anyway).
export function isSafeIconSrc(src) {
  if (typeof src !== 'string' || !src || src.length > 2048) return false;
  if (/[\s"'<>`\\\u0000-\u001f\u007f]/.test(src)) return false;
  let u;
  try { u = new URL(src); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.search || u.hash || src.includes('?') || src.includes('#')) return false;
  return ICON_PATH_RE.test(u.pathname);
}

// Copy of `cat` with `icon_src`: apiBase + icon_url when both are vetted, else
// null. A falsy `cat` is returned as is.
export function withIconSrc(cat, apiBase) {
  if (!cat) return cat;
  let src = null;
  if (typeof cat.icon_url === 'string' && ICON_PATH_RE.test(cat.icon_url) && typeof apiBase === 'string') {
    const candidate = apiBase.replace(/\/+$/, '') + cat.icon_url;
    if (isSafeIconSrc(candidate)) src = candidate;
  }
  return { ...cat, icon_src: src };
}

// Escape for an HTML attribute value or text node.
export function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

// ── Legend ────────────────────────────────────────────────────────────────────
const mostCommonLabel = (labels) => {
  let name = ''; let max = -1;
  labels.forEach((n, lbl) => { if (n > max) { max = n; name = lbl; } });
  return name;
};

// One row per category in sort_order (zero-count rows kept; `found` counts only
// for trackable types), then one row per uncategorised style present, in first
// appearance order. Row: { key, categoryId, name, group, color, icon, iconSrc,
// trackable, count, found }. Uncategorised rows: key 'u:…', categoryId null,
// name = the most common pin label, group UNCATEGORISED, trackable false.
export function buildCategoryLegend(pins, categories) {
  const cats = bySortOrder(categories);
  const byId = new Map(cats.map(c => [c.id, c]));
  const tally = new Map(); // key -> { count, found }
  const unc = new Map();   // key -> { color, icon, count, labels }
  (pins || []).forEach(p => {
    const key = legendKeyOf(p, byId);
    if (key.startsWith('c:')) {
      const t = tally.get(key) || { count: 0, found: 0 };
      t.count++;
      if (p.found) t.found++;
      tally.set(key, t);
    } else {
      const s = parseStyle(p.color);
      const u = unc.get(key) || { color: s.color, icon: s.icon, count: 0, labels: new Map() };
      u.count++;
      u.labels.set(p.label, (u.labels.get(p.label) || 0) + 1);
      unc.set(key, u);
    }
  });

  const entries = cats.map(c => {
    const t = tally.get(`c:${c.id}`);
    const trackable = !!c.trackable;
    return {
      key: `c:${c.id}`,
      categoryId: c.id,
      name: c.label,
      group: String(c.group_name ?? '').trim() || OTHER_GROUP,
      color: c.color,
      icon: c.icon,
      iconSrc: iconAttachmentId(c.icon) !== null ? (c.icon_src || null) : null,
      trackable,
      count: t ? t.count : 0,
      found: trackable && t ? t.found : 0,
    };
  });
  unc.forEach((u, key) => {
    entries.push({
      key, categoryId: null, name: mostCommonLabel(u.labels), group: UNCATEGORISED,
      color: u.color, icon: u.icon, iconSrc: null, trackable: false, count: u.count, found: 0,
    });
  });
  return entries;
}

// Entries grouped for display: [{ group, rows }]. Order: groups by first
// appearance, then OTHER_GROUP, then UNCATEGORISED last. `query` matches the
// name or the group (case-insensitive); empty groups are dropped.
export function groupCategoryLegend(entries, query = '') {
  const q = String(query || '').trim().toLowerCase();
  const rows = (entries || []).filter(e =>
    !q || String(e.name || '').toLowerCase().includes(q) || String(e.group || '').toLowerCase().includes(q));
  const order = [];
  rows.forEach(e => { if (!order.includes(e.group)) order.push(e.group); });
  const rank = (g) => (g === UNCATEGORISED ? 2 : g === OTHER_GROUP ? 1 : 0);
  const sorted = order
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (rank(a.g) - rank(b.g)) || (a.i - b.i))
    .map(x => x.g);
  return sorted.map(group => ({ group, rows: rows.filter(e => e.group === group) }));
}

// ── Per-key lookups ───────────────────────────────────────────────────────────
// Map<'c:<id>', percent> for categories with a from-zoom (> 0). Absent = always.
export function minZoomByCategory(categories) {
  const m = new Map();
  (categories || []).forEach(c => {
    if (Number.isFinite(c.min_zoom) && c.min_zoom > 0) m.set(`c:${c.id}`, c.min_zoom);
  });
  return m;
}

// Set<'c:<id>'> of the trackable categories.
export function trackableKeySet(categories) {
  return new Set((categories || []).filter(c => c.trackable === true).map(c => `c:${c.id}`));
}

// ── Migrations of stored keys ─────────────────────────────────────────────────
// Old hidden set (["color:icon", ...]) -> new keys: every category whose
// styleString equals the old key becomes `c:<id>`, and `u:<key>` is added
// as well. Deduplicated, in input order; non-strings ignored.
export function translateHiddenTypes(oldKeys, categories) {
  const out = [];
  const add = (k) => { if (!out.includes(k)) out.push(k); };
  const cats = bySortOrder(categories);
  (Array.isArray(oldKeys) ? oldKeys : []).forEach(k => {
    if (typeof k !== 'string' || !k) return;
    cats.forEach(c => { if (styleString(c) === k) add(`c:${c.id}`); });
    add(`u:${k}`);
  });
  return out;
}

// Quick-add chips, one per category in sort_order:
// [{ key: 'c:<id>', id, label, group, color, icon, iconSrc, trackable }].
export function categoryChips(categories) {
  return bySortOrder(categories).map(c => ({
    key: `c:${c.id}`,
    id: c.id,
    label: c.label,
    group: String(c.group_name ?? '').trim(),
    color: c.color,
    icon: c.icon,
    iconSrc: iconAttachmentId(c.icon) !== null ? (c.icon_src || null) : null,
    trackable: !!c.trackable,
  }));
}

// Stored quick-add key -> a current one, or null. `c:<id>` stays if that
// category exists; an old "color:icon" maps to the first category with that
// style; anything else is null.
export function migrateQuickKey(stored, categories) {
  if (typeof stored !== 'string' || !stored) return null;
  const cats = bySortOrder(categories);
  if (stored.startsWith('c:')) return cats.some(c => `c:${c.id}` === stored) ? stored : null;
  if (stored.startsWith('u:')) return null;
  const hit = cats.find(c => styleString(c) === stored);
  return hit ? `c:${hit.id}` : null;
}

// ── Pins ──────────────────────────────────────────────────────────────────────
// { [mapId]: pins[] } with an array for every id in allMapIds (even empty).
// Pins of unknown maps are dropped. Order within a map is kept.
export function groupPinsByMap(pins, allMapIds) {
  const out = {};
  (allMapIds || []).forEach(id => { out[id] = []; });
  (pins || []).forEach(p => {
    if (Object.prototype.hasOwnProperty.call(out, p.map_id)) out[p.map_id].push(p);
  });
  return out;
}

const uncategorisedPins = (pins, categories) => {
  const ids = new Set((categories || []).map(c => c.id));
  return (pins || []).filter(p => {
    const id = catIdOf(p);
    return id === null || !ids.has(id);
  });
};

// First built-in-icon category (in sort_order) whose style is `key`.
const builtinCategoryForStyle = (categories, key) =>
  bySortOrder(categories).find(c => iconAttachmentId(c.icon) === null && styleString(c) === key);

// Uncategorised styles present in `pins`, most pins first (ties: first seen):
// [{ key: 'u:…', style, color, icon, count, label, adoptCategoryId }].
// `adoptCategoryId` is the built-in type with that style, or null (-> create).
export function uncategorisedStyles(pins, categories) {
  const tally = new Map();
  uncategorisedPins(pins, categories).forEach(p => {
    const s = parseStyle(p.color);
    const style = typeKey(s.color, s.icon);
    const t = tally.get(style) || { style, color: s.color, icon: s.icon, count: 0, labels: new Map() };
    t.count++;
    t.labels.set(p.label, (t.labels.get(p.label) || 0) + 1);
    tally.set(style, t);
  });
  return [...tally.values()]
    .map(t => ({
      key: `u:${t.style}`, style: t.style, color: t.color, icon: t.icon, count: t.count,
      label: mostCommonLabel(t.labels),
      adoptCategoryId: builtinCategoryForStyle(categories, t.style)?.id ?? null,
    }))
    .sort((a, b) => b.count - a.count);
}

// What the popup's "Track progress for this type" switch should do.
//   { action: 'patch',  id, trackable }          categorised pin: flip the type
//   { action: 'adopt',  id, alsoTrack }          a built-in type has this style:
//                                                adopt, then PATCH trackable:true if alsoTrack
//   { action: 'create', body }                   POST body, then adopt it
// `pins` supplies the label for a new type (most common among the uncategorised
// pins of that style, else the pin's own label, else `fallbackLabel`, else the icon id).
export function planTrackToggle(pin, categories, pins, fallbackLabel = '') {
  const cats = Array.isArray(categories) ? categories : [];
  const id = catIdOf(pin);
  const own = id !== null ? cats.find(c => c.id === id) : undefined;
  if (own) return { action: 'patch', id: own.id, trackable: !own.trackable };

  const s = parseStyle(pin?.color);
  const style = typeKey(s.color, s.icon);
  const existing = builtinCategoryForStyle(cats, style);
  if (existing) return { action: 'adopt', id: existing.id, alsoTrack: !existing.trackable };

  const labels = new Map();
  uncategorisedPins(pins, cats).forEach(p => {
    const ps = parseStyle(p.color);
    if (typeKey(ps.color, ps.icon) === style && p.label) labels.set(p.label, (labels.get(p.label) || 0) + 1);
  });
  const label = (mostCommonLabel(labels) || String(pin?.label || '').trim() || fallbackLabel || s.icon).slice(0, 80);
  return { action: 'create', body: { label, color: s.color, icon: s.icon, trackable: true } };
}

// ── Search ────────────────────────────────────────────────────────────────────
// `type:x` match. `x` (any case): 'uncategorised'/'uncategorized' matches pins
// without a category; otherwise a substring of the category label or group
// name (an uncategorised pin matches on its icon id). Empty `x` matches all.
export function typeMatches(pin, category, x) {
  const q = String(x ?? '').trim().toLowerCase();
  if (!q) return true;
  if (!category) {
    if (q === 'uncategorised' || q === 'uncategorized') return true;
    return parseStyle(pin?.color).icon.toLowerCase().includes(q);
  }
  if (q === 'uncategorised' || q === 'uncategorized') return false;
  return String(category.label || '').toLowerCase().includes(q)
    || String(category.group_name || '').toLowerCase().includes(q);
}

// ── Reorder ───────────────────────────────────────────────────────────────────
// New array with the item at `index` moved by `delta` places (-1 up, +1 down).
// Out-of-range moves return an unchanged copy.
export function moveItem(list, index, delta) {
  const out = [...(list || [])];
  const to = index + delta;
  if (!Number.isInteger(index) || !Number.isInteger(delta)
      || index < 0 || index >= out.length || to < 0 || to >= out.length) return out;
  const [item] = out.splice(index, 1);
  out.splice(to, 0, item);
  return out;
}
