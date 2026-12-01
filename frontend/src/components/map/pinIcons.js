'use client';

// ── Leaflet divIcons for map pins and clusters ────────────────────────────────
// Leaflet inserts divIcon `html` with innerHTML, so the only HTML that goes in
// here is our own markup: the PinIcon SVGs (rendered by React, attributes
// escaped) and numbers. Pin colours and icons come from user data, so both are
// reduced to the known PIN_COLORS / PIN_TYPES ids first — that also keeps the
// cache bounded (6 colours × 6 icons × found/not = 72 entries).
//
// Image icons (a category's `iconSrc`): the html is our own fixed template with a
// URL that passes isSafeIconSrc, attribute-escaped; no user text goes in. The
// per-(iconSrc, color, found) caches are size-bounded (oldest entry dropped).
//
// The SVG markup is produced once per style by rendering the existing PinIcon
// into a detached element with createRoot + flushSync and reading innerHTML —
// the same artwork as everywhere else, without pulling react-dom/server into the
// client bundle. flushSync can't flush while React is rendering or committing
// (it warns and renders nothing), so every style is rendered up front when this
// module is first evaluated (the dynamic import of MapCanvas), never from inside
// an effect.
//
// Imported only by MapCanvas/usePinLayer (Leaflet touches `window` at import).

import L from 'leaflet';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { FiCheck } from 'react-icons/fi';
import { PIN_COLORS, PIN_TYPES, PinIcon, parsePinStyle } from '@/constants/pins';
import { isSafeIconSrc, escapeAttr } from '@/utils/mapCategories.mjs';

const ICON_IDS = PIN_TYPES.map(t => t.id);
const FALLBACK_ICON = ICON_IDS[ICON_IDS.length - 1]; // what PinIcon falls back to

// A stored "color:icon" string → a known { color, icon }.
export function safeStyle(stored) {
  const s = parsePinStyle(stored);
  return {
    color: PIN_COLORS.includes(s.color) ? s.color : 'blue',
    icon: ICON_IDS.includes(s.icon) ? s.icon : FALLBACK_ICON,
  };
}

const htmlCache = new Map(); // `${color}:${icon}:${found ? 1 : 0}` → markup
const MAX_IMG_CACHE = 500;   // bound for the image-icon html and divIcon caches
const imgHtmlCache = new Map(); // `${iconSrc}|${color}|${found}` → markup
let FOUND_BADGE_HTML = '';

function setBounded(map, key, value) {
  if (map.size >= MAX_IMG_CACHE) map.delete(map.keys().next().value);
  map.set(key, value);
}

function renderMarkup(color, icon, found) {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(
    // Sized by the marker box (iconSize), so one markup serves every size.
    // `.map-pin-body` is what the "scale with map" transform applies to, so the
    // found badge scales along with the artwork.
    <div className="map-pin-body">
      <PinIcon color={color} icon={icon} size="100%" />
      {found && <span className="map-pin-found-badge"><FiCheck size={9} /></span>}
    </div>
  ));
  const html = host.innerHTML;
  root.unmount();
  return html;
}

function warm() {
  if (typeof document === 'undefined' || htmlCache.size) return;
  {
    const host = document.createElement('div');
    const root = createRoot(host);
    flushSync(() => root.render(<span className="map-pin-found-badge"><FiCheck size={9} /></span>));
    FOUND_BADGE_HTML = host.innerHTML;
    root.unmount();
  }
  for (const color of PIN_COLORS) {
    for (const icon of ICON_IDS) {
      for (const found of [false, true]) {
        htmlCache.set(`${color}:${icon}:${found ? 1 : 0}`, renderMarkup(color, icon, found));
      }
    }
  }
}
warm();

// The markup for a style, from the cache filled above.
export function pinIconHtml(color, icon, { found = false } = {}) {
  const key = `${color}:${icon}:${found ? 1 : 0}`;
  let html = htmlCache.get(key);
  if (html == null) {
    // Only reachable with an unsanitised style; render outside React's work loop.
    html = renderMarkup(color, icon, found);
    htmlCache.set(key, html);
  }
  return html;
}

// Markup for an image icon, or null when the URL isn't safe.
function imgIconHtml(iconSrc, color, found) {
  if (!isSafeIconSrc(iconSrc)) return null;
  const key = `${iconSrc}|${color}|${found ? 1 : 0}`;
  let html = imgHtmlCache.get(key);
  if (html == null) {
    html = `<div class="map-pin-body map-pin-body--img" style="--pin-ring:var(--color-pin-${color})">`
      + `<img class="map-pin-img" src="${escapeAttr(iconSrc)}" alt="" draggable="false" referrerpolicy="no-referrer">`
      + `${found ? FOUND_BADGE_HTML : ''}</div>`;
    setBounded(imgHtmlCache, key, html);
  }
  return html;
}

const iconCache = new Map();

// A centre-anchored divIcon for a pin — the same anchor as the old viewer, so
// existing pins land on the same image pixel. `stored` is the pin's "color:icon".
// `iconSrc` (a vetted category image URL) draws an image pin; unsafe → SVG pin.
export function pinDivIcon(stored, size, { found = false, open = false, iconSrc = null } = {}) {
  const { color, icon } = safeStyle(stored);
  const px = Math.max(8, Math.round(Number(size) || 28));
  const imgHtml = iconSrc ? imgIconHtml(iconSrc, color, found) : null;
  const key = `${imgHtml ? iconSrc : ''}|${color}:${icon}:${found ? 1 : 0}:${open ? 1 : 0}:${px}`;
  let divIcon = iconCache.get(key);
  if (!divIcon) {
    divIcon = L.divIcon({
      html: imgHtml ?? pinIconHtml(color, icon, { found }),
      className: 'map-pin' + (found ? ' map-pin--found' : '') + (open ? ' map-pin--open' : ''),
      iconSize: [px, px],
      iconAnchor: [px / 2, px / 2],
    });
    setBounded(iconCache, key, divIcon);
  }
  return divIcon;
}

// A cluster bubble wearing its dominant colour. A zero-size icon anchored on the
// point; the bubble centres itself on it in CSS, so its width can follow the
// count. Only a sanitised colour id and a number reach the markup.
export function clusterDivIcon(count, color, allFound) {
  const c = PIN_COLORS.includes(color) ? color : 'blue';
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return L.divIcon({
    html: `<div class="map-cluster${allFound ? ' map-cluster--found' : ''}" `
        + `style="background: var(--color-pin-${c})" title="${n} markers">${n}</div>`,
    className: 'map-cluster-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

// A numbered path waypoint (the first one is the start).
export function waypointDivIcon(index) {
  const n = Math.max(0, Math.floor(Number(index) || 0));
  return L.divIcon({
    html: `<div class="map-waypoint${n === 0 ? ' map-waypoint--start' : ''}">${n + 1}</div>`,
    className: 'map-waypoint-icon',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

// The pulsing dot shown where a pin is about to be placed.
export const ghostDivIcon = typeof document === 'undefined' ? null : L.divIcon({
  html: '<div class="map-ghost-ring"></div><div class="map-ghost-dot"></div>',
  className: 'map-ghost',
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});
