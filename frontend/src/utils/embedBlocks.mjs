// ── Embed blocks in notes ─────────────────────────────────────────────────────
// Pure helpers for the ```map and ```build fenced blocks (no React, no Leaflet,
// so they run under `node --test`). The ```map block:
//
//   id: 12              game_maps.id (required; a bare "12" works too)
//   view: 45,30,1.5     camera, same as the Map page's #x,y,scale (optional)
//   frame: 560x240      size of the box the view was chosen in (optional); a box of
//                       another size is zoomed so that whole area stays visible
//   pin: 88             map_pins.id to highlight, and to centre on without a view
//   height: 260         px, 180–480 (optional)

import { encodeCamera, parseCameraHash } from './mapGeo.mjs';

export const EMBED_HEIGHT = { min: 180, max: 480, fallback: 240 };

const MAX_ID = 2147483647; // Postgres INTEGER; the API answers 500 above it

const positiveInt = (v) => {
  const n = /^\d+$/.test(v) ? Number(v) : 0;
  return n > 0 && n <= MAX_ID ? n : null;
};

/** {id, cam: {x, y, scale} | null, frame: {w, h} | null, pin, height}. Bad or missing values become null / the default. */
export function parseMapBlock(raw) {
  const out = { id: null, cam: null, frame: null, pin: null, height: EMBED_HEIGHT.fallback };
  for (const line of String(raw ?? '').split('\n')) {
    const text = line.trim();
    if (/^\d+$/.test(text)) { out.id ??= positiveInt(text); continue; }
    const m = /^([a-z]+)\s*:\s*(.*)$/i.exec(text);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'id') out.id = positiveInt(value);
    else if (key === 'pin') out.pin = positiveInt(value);
    else if (key === 'view') out.cam = parseCameraHash(value.replace(/\s+/g, ''));
    else if (key === 'frame') {
      const size = /^(\d+)\s*x\s*(\d+)$/i.exec(value);
      const w = positiveInt(size?.[1] ?? ''), h = positiveInt(size?.[2] ?? '');
      out.frame = w && h ? { w, h } : null;
    }
    else if (key === 'height') {
      const n = Number.parseFloat(value);
      if (Number.isFinite(n)) out.height = Math.round(Math.min(EMBED_HEIGHT.max, Math.max(EMBED_HEIGHT.min, n)));
    }
  }
  return out;
}

const viewValue = (cam) => encodeCamera(cam).slice(1);

// The body lines for a picker choice {id, cam?, frame?, pin?}.
const choiceLines = ({ id, cam = null, frame = null, pin = null }) => [
  `id: ${id}`,
  ...(cam ? [`view: ${viewValue(cam)}`] : []),
  ...(cam && frame ? [`frame: ${Math.round(frame.w)}x${Math.round(frame.h)}`] : []),
  ...(pin ? [`pin: ${pin}`] : []),
];

/** A new fenced block, without surrounding blank lines. */
export function formatMapBlock(choice) {
  return ['```map', ...choiceLines(choice), '```'].join('\n');
}

// A pin is shown at this multiple of the whole-map zoom, kept within these scales.
const PIN_ZOOM = { overFit: 3, min: 0.5, max: 2 };

/**
 * The camera {x, y, scale} for an embed box `viewport` {w, h} on an image `size`
 * {w, h}, or null to fit the whole map. `cam` (view:) wins over `point` (the
 * pin, {x_percent, y_percent}).
 */
export function embedCamera({ cam, frame, point, viewport, size }) {
  const hasBox = viewport?.w > 0 && viewport?.h > 0;
  if (cam) {
    if (!frame || !hasBox) return cam;
    return { ...cam, scale: cam.scale * Math.min(viewport.w / frame.w, viewport.h / frame.h) };
  }
  if (!point || !hasBox || !(size?.w > 0 && size?.h > 0)) return null;
  const fit = Math.min(viewport.w / size.w, viewport.h / size.h);
  const scale = Math.min(PIN_ZOOM.max, Math.max(PIN_ZOOM.min, fit * PIN_ZOOM.overFit));
  return { x: point.x_percent, y: point.y_percent, scale };
}

/** The Map page deep link: ?map=&pin=#x,y,scale. */
export function mapDeepLink({ gameId, ptId, mapId, pin = null, cam = null }) {
  const query = `map=${mapId}${pin ? `&pin=${pin}` : ''}`;
  return `/game/${gameId}/${ptId}/map?${query}${cam ? encodeCamera(cam) : ''}`;
}

/**
 * Rewrite the ```map block on lines [startLine, endLine] (1-based) with a picker
 * choice: another map, or another focus. The old view, frame and pin lines go;
 * `height:`, quote and list indentation are kept. Returns the new markdown, or
 * null if there is no map fence on startLine.
 */
export function retargetMapBlock(markdown, startLine, endLine, choice) {
  const lines = String(markdown).split('\n');
  const open = lines[startLine - 1];
  const fence = /(`{3,}|~{3,})[ \t]*map\b/.exec(open ?? '');
  if (!fence) return null;
  const prefix = open.slice(0, fence.index).replace(/[^>\s]/g, ' ');
  const closed = endLine > startLine
    && /^[>\s]*(`{3,}|~{3,})\s*$/.test(lines[endLine - 1] ?? '');
  const body = lines.slice(startLine, closed ? endLine - 1 : endLine);
  const kept = body.filter(l => /^[>\s]*height\s*:/i.test(l));
  const next = choiceLines(choice).map(l => prefix + l);
  lines.splice(startLine, body.length, ...next, ...kept);
  return lines.join('\n');
}

// ── ```build blocks ───────────────────────────────────────────────────────────
// `id: 7`, or a bare `7`. The server reads the same when it expands a shared note.

/** {id}: game_builds.id, or null when missing or bad. */
export function parseBuildBlock(raw) {
  let id = null;
  for (const line of String(raw ?? '').split('\n')) {
    const m = /^(?:id\s*:\s*)?(\d+)$/i.exec(line.trim());
    if (m) id = m[1];
  }
  return { id: id === null ? null : positiveInt(id) };
}

/** A new fenced block, without surrounding blank lines. */
export const formatBuildBlock = (id) => ['```build', `id: ${id}`, '```'].join('\n');

/**
 * Point the ```build block on lines [startLine, endLine] (1-based) at another
 * build, keeping quote and list indentation. Returns the new markdown, or null
 * if there is no build fence on startLine.
 */
export function retargetBuildBlock(markdown, startLine, endLine, id) {
  const lines = String(markdown).split('\n');
  const open = lines[startLine - 1];
  const fence = /(`{3,}|~{3,})[ \t]*build\b/.exec(open ?? '');
  if (!fence) return null;
  const prefix = open.slice(0, fence.index).replace(/[^>\s]/g, ' ');
  const closed = endLine > startLine
    && /^[>\s]*(`{3,}|~{3,})\s*$/.test(lines[endLine - 1] ?? '');
  lines.splice(startLine, (closed ? endLine - 1 : endLine) - startLine, `${prefix}id: ${id}`);
  return lines.join('\n');
}
