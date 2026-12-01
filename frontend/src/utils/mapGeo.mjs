// ── Map geometry ──────────────────────────────────────────────────────────────
// Pure helpers for the Leaflet map viewer (no Leaflet import, so they run under
// `node --test`). The viewer uses a y-down CRS.Simple in which one map unit is
// one natural image pixel:
//   - a pin at (x%, y%) sits at LatLng(y/100*h, x/100*w)
//   - at zoom z one unit is 2^z screen px, so the old viewer's `scale` (screen px
//     per natural image px) is exactly 2^zoom.
// `size` is always the image's natural size `{ w, h }` in pixels.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ── Percent ⇄ LatLng ─────────────────────────────────────────────────────────
export function percentToLatLng(x, y, size) {
  return [(y / 100) * size.h, (x / 100) * size.w];
}

// `clamp: true` keeps the result on the image (placement and drag); the camera
// centre may legitimately sit off the image, so it isn't clamped by default.
export function latLngToPercent(lat, lng, size, { clamp: doClamp = false } = {}) {
  const x = (lng / size.w) * 100;
  const y = (lat / size.h) * 100;
  return doClamp ? { x: clamp(x, 0, 100), y: clamp(y, 0, 100) } : { x, y };
}

// [[south-west], [north-east]] in Leaflet terms; with a y-down CRS that is the
// top-left and bottom-right corners of the image.
export function imageBounds(size) {
  return [[0, 0], [size.h, size.w]];
}

// ── Zoom ⇄ scale ─────────────────────────────────────────────────────────────
export const MAX_ZOOM = 3;                 // scale 8, the old viewer's maximum
export const ZOOM_STEP = Math.log2(1.25);  // one +/- press, as before

export const scaleToZoom = (scale) => Math.log2(scale);
export const zoomToScale = (zoom) => 2 ** zoom;

// A pin type's `minZoom` setting is a percent of `scale` (0 = always shown).
// Returns the Leaflet zoom from which the type is visible.
export function minZoomPercentToZoom(pct) {
  const n = Number(pct);
  return Number.isFinite(n) && n > 0 ? Math.log2(n / 100) : -Infinity;
}

export const clampZoom = (zoom, min, max) => clamp(zoom, min, max);

// The zoom at which the whole image fits a viewport `{w, h}` with `pad` px on
// every side; null when the viewport has no room yet. (Leaflet's getBoundsZoom
// clamps to the current minZoom, which is exactly what this feeds.)
export function fitZoom(viewport, size, pad = 0) {
  const w = (viewport?.w || 0) - pad * 2, h = (viewport?.h || 0) - pad * 2;
  if (w <= 0 || h <= 0 || !size?.w || !size?.h) return null;
  return Math.log2(Math.min(w / size.w, h / size.h));
}

// The lowest zoom: one level below the fit, in whole levels (markercluster
// needs an integer minZoom), never above `max`.
export function minZoomFor(viewport, size, pad = 0, max = MAX_ZOOM) {
  const fit = fitZoom(viewport, size, pad);
  return fit == null ? null : Math.min(Math.floor(fit - 1), max);
}

// ── Framing ──────────────────────────────────────────────────────────────────
// The bounding box of a set of pins (`{x_percent, y_percent}`), in image px as
// LatLng bounds. One pin (or a straight row) has no extent on an axis, so each
// axis gets a floor of 15% of the image, grown about the box's centre.
export function frameBounds(points, size) {
  if (!points?.length) return null;
  const xs = points.map(p => (p.x_percent / 100) * size.w);
  const ys = points.map(p => (p.y_percent / 100) * size.h);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const minW = size.w * 0.15, minH = size.h * 0.15;
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
  return [[y0, x0], [y1, x1]];
}

// ── Deep links ───────────────────────────────────────────────────────────────
// `#cx,cy,scale`: centre in 0-100 percent, scale as above. Same regex and
// precision as the old viewer, so links work in both directions.
export const CAMERA_HASH = /^#?(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/;

export function parseCameraHash(hash) {
  const m = CAMERA_HASH.exec(hash || '');
  if (!m) return null;
  const cam = { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]) };
  return cam.scale > 0 ? cam : null;
}

export const encodeCamera = (c) => `#${c.x.toFixed(2)},${c.y.toFixed(2)},${c.scale.toFixed(3)}`;

// ── Stored cameras ───────────────────────────────────────────────────────────
// New store: `grimoire:mapCam:<gameId>` = { [mapId]: {cx, cy, scale} | null }.
// A `null` entry means "fit this map" (set when a map's image is replaced) and
// stops the fallback to the old store. Old store (read only, never written, so
// a rolled-back build still finds it): `grimoire:mapView:<gameId>` =
// { [mapId]: {x, y, scale} } with x/y the screen offset of the image's top-left.
export const cameraKey = (gameId) => `grimoire:mapCam:${gameId}`;
export const legacyCameraKey = (gameId) => `grimoire:mapView:${gameId}`;

const finite = (...vs) => vs.every(Number.isFinite);

function parseJsonObject(raw) {
  try {
    const v = JSON.parse(raw || 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export function parseCameraStore(raw) {
  return Object.fromEntries(Object.entries(parseJsonObject(raw)).filter(([, v]) =>
    v === null || (v && finite(v.cx, v.cy, v.scale) && v.scale > 0)));
}

export function parseLegacyCameraStore(raw) {
  return Object.fromEntries(Object.entries(parseJsonObject(raw)).filter(([, v]) =>
    v && finite(v.x, v.y, v.scale) && v.scale > 0));
}

// The old viewer's screen-offset camera → percent centre, given the viewport it
// was stored for (the same container element, so the conversion is exact).
export function legacyCameraToCenter(cam, viewport, size) {
  return {
    cx: ((viewport.w / 2 - cam.x) / cam.scale / size.w) * 100,
    cy: ((viewport.h / 2 - cam.y) / cam.scale / size.h) * 100,
    scale: cam.scale,
  };
}

// The camera to restore for a map: the new store first; an explicit `null`
// means fit; otherwise the old store converted; otherwise null (fit).
export function resolveStoredCamera({ store, legacyStore, mapId, viewport, size }) {
  if (store && Object.prototype.hasOwnProperty.call(store, mapId)) return store[mapId] || null;
  const old = legacyStore?.[mapId];
  if (old && viewport?.w && viewport?.h && size?.w && size?.h) {
    return legacyCameraToCenter(old, viewport, size);
  }
  return null;
}
