// Pure helpers for map floors (a base map plus its floors). No React, no Leaflet.
// Every helper takes one playthrough's map list (rows with id, name, parent_map_id,
// layer_order, updated_at, created_at). Invalid links never throw: the map is a base.

const ASPECT_EPS = 1e-9; // so exactly 1% (101x100 vs 100x100) is not lost to float error

const floorOrder = (a, b) => ((a.layer_order ?? 0) - (b.layer_order ?? 0)) || (a.id - b.id);

// A map names a parent that exists, is not itself, and is not itself a floor by its own row.
function validParentId(m, byId) {
  const pid = m.parent_map_id;
  if (pid == null || pid === m.id) return null;
  const parent = byId.get(pid);
  if (!parent) return null;
  if (parent.parent_map_id != null && parent.parent_map_id !== parent.id && byId.has(parent.parent_map_id)) return null;
  return pid;
}

/** [{map, floors:[map]}]: bases in input order, floors by (layer_order, id). Every map appears once. */
export function buildMapTree(maps) {
  const list = maps || [];
  const byId = new Map(list.map(m => [m.id, m]));
  const floorsOf = new Map();
  for (const m of list) {
    const pid = validParentId(m, byId);
    if (pid != null) {
      if (!floorsOf.has(pid)) floorsOf.set(pid, []);
      floorsOf.get(pid).push(m);
    }
  }
  const nodes = [];
  for (const m of list) {
    if (validParentId(m, byId) != null) continue;
    nodes.push({ map: m, floors: (floorsOf.get(m.id) || []).slice().sort(floorOrder) });
  }
  return nodes;
}

/** Latest `updated_at ?? created_at` (original value) of the base and its floors; null if none. */
export function regionDate(node) {
  let best = null;
  let bestT = -Infinity;
  for (const m of [node.map, ...(node.floors || [])]) {
    const v = m.updated_at ?? m.created_at;
    if (v == null) continue;
    const t = typeof v === 'number' ? v : Date.parse(v);
    if (Number.isNaN(t)) continue;
    if (t > bestT) { bestT = t; best = v; }
  }
  return best;
}

/** {base, members:[base, ...floors]} in region order, or null for an unknown id. */
export function regionOf(mapId, maps) {
  const nodes = buildMapTree(maps);
  for (const n of nodes) {
    if (n.map.id === mapId || n.floors.some(f => f.id === mapId)) {
      return { base: n.map, members: [n.map, ...n.floors] };
    }
  }
  return null;
}

/** The member at index +-1 from mapId, or null at either end (no wrap) or if unknown. */
export function adjacentFloor(region, mapId, dir) {
  if (!region) return null;
  const i = region.members.findIndex(m => m.id === mapId);
  if (i < 0) return null;
  return region.members[i + (dir < 0 ? -1 : 1)] ?? null;
}

const validSize = (s) => !!s && s.w > 0 && s.h > 0 && Number.isFinite(s.w) && Number.isFinite(s.h);

/** Aspect ratios within `tol` (relative). False for missing or non-positive sizes. */
export function aspectMatches(a, b, tol = 0.01) {
  if (!validSize(a) || !validSize(b)) return false;
  return Math.abs((a.w / a.h) / (b.w / b.h) - 1) <= tol + ASPECT_EPS;
}

/** view {x, y, scale} (percent centre) -> {cx, cy, scale} on the new image, or null (fit instead). */
export function carryCamera(view, fromSize, toSize, tol = 0.01) {
  if (!view || !aspectMatches(fromSize, toSize, tol)) return null;
  return { cx: view.x, cy: view.y, scale: view.scale * fromSize.w / toSize.w };
}

/** All pins of the region's members (pinsByMap is keyed by map id). */
export function regionPins(region, pinsByMap) {
  if (!region) return [];
  return region.members.flatMap(m => (pinsByMap && pinsByMap[m.id]) || []);
}

/** Map<mapId, label>: "Base › Floor" for a valid floor, else the map's name. */
export function mapLabels(mapsByPt, sep = ' › ') {
  const out = new Map();
  for (const maps of Object.values(mapsByPt || {})) {
    for (const { map, floors } of buildMapTree(maps)) {
      out.set(map.id, map.name);
      for (const f of floors) out.set(f.id, `${map.name}${sep}${f.name}`);
    }
  }
  return out;
}

/** Whether buildMapTree gives the map any floor. */
export function hasFloors(mapId, maps) {
  return buildMapTree(maps).some(n => n.map.id === mapId && n.floors.length > 0);
}

/** Bases the map may join: listed, not itself, not its current base. [] when the map has floors. */
export function floorCandidates(map, maps) {
  if (!map || hasFloors(map.id, maps)) return [];
  const current = regionOf(map.id, maps);
  const currentBaseId = current && current.base.id !== map.id ? current.base.id : null;
  return buildMapTree(maps)
    .map(n => n.map)
    .filter(b => b.id !== map.id && b.id !== currentBaseId);
}

/** 'region' falls back to 'map' for a standalone map; other values unchanged. */
export function effectiveScope(scope, regionSize) {
  return scope === 'region' && !(regionSize >= 2) ? 'map' : scope;
}

/** New mapsByPt with parent_map_id and layer_order merged by id; nothing else touched. */
export function applyLayout(mapsByPt, rows) {
  const byId = new Map((rows || []).map(r => [r.id, r]));
  const out = {};
  for (const [ptId, maps] of Object.entries(mapsByPt || {})) {
    out[ptId] = maps.map(m => {
      const r = byId.get(m.id);
      return r ? { ...m, parent_map_id: r.parent_map_id, layer_order: r.layer_order } : m;
    });
  }
  return out;
}

/** {next, promoted}: the deleted map's floors get parent_map_id null; promoted is their count. */
export function promoteFloorsOf(mapsByPt, deletedId) {
  let promoted = 0;
  const next = {};
  for (const [ptId, maps] of Object.entries(mapsByPt || {})) {
    next[ptId] = maps.map(m => {
      if (m.parent_map_id === deletedId && m.id !== deletedId) { promoted++; return { ...m, parent_map_id: null }; }
      return m;
    });
  }
  return { next, promoted };
}

/** Decorated pins that are not found and whose legendKey is trackable. */
export function countUnfound(pins, trackableKeys) {
  return (pins || []).filter(p => !p.found && trackableKeys.has(p.legendKey)).length;
}
