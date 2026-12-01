// Map floors and layers: schema, input validation, the move rules and the transactional move.
// Pure helpers plus functions that take a `client` / `db` ({ query(text, params) }) argument.
// This module must not import db.js, so it can be unit-tested without a database.
// A base map has parent_map_id NULL; a floor has parent_map_id = its base (one level only).
import { parseId } from './mapCategories.js';

export const MAX_FLOORS = 50;

// Mirrored in scripts/init.js (fresh installs). Every statement is idempotent and writes no rows.
export const MAP_FLOOR_DDL = [
  `ALTER TABLE game_maps ADD COLUMN IF NOT EXISTS parent_map_id INTEGER REFERENCES game_maps(id) ON DELETE SET NULL`,
  `ALTER TABLE game_maps ADD COLUMN IF NOT EXISTS layer_order INTEGER NOT NULL DEFAULT 0`,
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint
                     WHERE conname = 'game_maps_parent_not_self' AND conrelid = 'game_maps'::regclass) THEN
       ALTER TABLE game_maps ADD CONSTRAINT game_maps_parent_not_self
         CHECK (parent_map_id IS NULL OR parent_map_id <> id);
     END IF;
   END $$`,
  `CREATE INDEX IF NOT EXISTS game_maps_parent_idx ON game_maps(parent_map_id) WHERE parent_map_id IS NOT NULL`,
];

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Body of PATCH /api/maps/:mapId/layer -> { ok:true, value:{ parentId, position } } | { ok:false, error }.
export function validateLayerInput(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid request body.' };
  if (!('parent_map_id' in body)) return { ok: false, error: 'parent_map_id is required.' };
  const raw = body.parent_map_id;
  let parentId = null;
  if (raw !== null) {
    if (typeof raw !== 'number' || parseId(raw) === null) {
      return { ok: false, error: 'parent_map_id must be a map id or null.' };
    }
    parentId = raw;
  }
  let position;
  if ('position' in body && body.position !== undefined) {
    const p = body.position;
    if (!Number.isInteger(p) || p < 0 || p > MAX_FLOORS) {
      return { ok: false, error: `position must be an integer from 0 to ${MAX_FLOORS}.` };
    }
    position = p;
  }
  return { ok: true, value: { parentId, position } };
}

// The rule matrix. map/parent are rows { playthrough_id, parent_map_id } or null/undefined when
// not found for this user. Returns { ok:true } or { ok:false, status, message }.
export function checkLayerMove({ mapId, map, parentId, parent, mapHasFloors, parentFloorCount }) {
  const fail = (status, message) => ({ ok: false, status, message });
  if (!map) return fail(404, 'Map not found.');
  if (parentId != null) {
    if (parentId === mapId) return fail(400, "A map can't be a floor of itself.");
    if (!parent) return fail(400, 'Unknown base map.');
    if (parent.playthrough_id !== map.playthrough_id) {
      return fail(400, 'A floor must be in the same playthrough as its base map.');
    }
    if (parent.parent_map_id != null) return fail(400, "That map is a floor, and floors can't have floors.");
    if (mapHasFloors) return fail(409, 'This map has floors. Move them first.');
    if (parentId !== map.parent_map_id && parentFloorCount >= MAX_FLOORS) {
      return fail(409, `A map can have at most ${MAX_FLOORS} floors.`);
    }
  }
  return { ok: true };
}

// New floor order for a base. Without `position` the map keeps its old index (or is appended).
export function planFloorOrder(ids, mapId, position) {
  const old = ids.indexOf(mapId);
  const rest = ids.filter((id) => id !== mapId);
  const at = position === undefined || position === null
    ? (old === -1 ? rest.length : Math.min(old, rest.length))
    : Math.min(position, rest.length);
  rest.splice(at, 0, mapId);
  return rest;
}

// Playthrough layout: [{ id, parent_map_id, layer_order }] for one user's playthrough.
export async function selectLayout(db, { userId, playthroughId }) {
  const r = await db.query(
    `SELECT id, parent_map_id, layer_order FROM game_maps
      WHERE playthrough_id = $1 AND user_id = $2 ORDER BY id`,
    [playthroughId, userId]
  );
  return r.rows;
}

// 1-based layer_order for the given floor ids, in array order.
async function renumber(client, ids, userId) {
  if (!ids.length) return;
  await client.query(
    `UPDATE game_maps g SET layer_order = v.ord
       FROM unnest($1::int[]) WITH ORDINALITY AS v(id, ord)
      WHERE g.id = v.id AND g.user_id = $2`,
    [ids, userId]
  );
}

const floorIds = async (client, baseId) =>
  (await client.query(
    'SELECT id FROM game_maps WHERE parent_map_id = $1 ORDER BY layer_order, id', [baseId]
  )).rows.map((r) => r.id);

// Attach, move, reorder or detach one map. Must run inside a transaction (the caller's
// withTransaction). Returns { status, body }: 200 { maps: layout } or { message } on a rule failure.
export async function moveMapLayer(client, { userId, mapId, parentId, position }) {
  const first = await client.query(
    'SELECT parent_map_id FROM game_maps WHERE id = $1 AND user_id = $2', [mapId, userId]
  );
  if (!first.rows.length) return { status: 404, body: { message: 'Map not found.' } };
  const oldParentId = first.rows[0].parent_map_id;

  // Lock every involved row in id order so two moves can't deadlock.
  const lockIds = [...new Set([mapId, parentId, oldParentId].filter((v) => v != null))].sort((a, b) => a - b);
  const locked = (await client.query(
    `SELECT id, playthrough_id, parent_map_id FROM game_maps
      WHERE id = ANY($1::int[]) AND user_id = $2 ORDER BY id FOR UPDATE`,
    [lockIds, userId]
  )).rows;
  const map = locked.find((r) => r.id === mapId);
  if (!map) return { status: 404, body: { message: 'Map not found.' } };
  if (map.parent_map_id !== oldParentId) {
    return { status: 409, body: { message: 'The map layout changed. Reload and try again.' } };
  }
  const parent = parentId != null ? locked.find((r) => r.id === parentId) : null;

  const mapHasFloors = (await client.query(
    'SELECT EXISTS(SELECT 1 FROM game_maps WHERE parent_map_id = $1) AS e', [mapId]
  )).rows[0].e;
  const parentFloorCount = parentId != null
    ? (await client.query(
      'SELECT COUNT(*)::int AS n FROM game_maps WHERE parent_map_id = $1 AND id <> $2', [parentId, mapId]
    )).rows[0].n
    : 0;

  const check = checkLayerMove({ mapId, map, parentId, parent, mapHasFloors, parentFloorCount });
  if (!check.ok) return { status: check.status, body: { message: check.message } };

  if (parentId === null) {
    if (oldParentId !== null) {
      await client.query(
        'UPDATE game_maps SET parent_map_id = NULL, layer_order = 0 WHERE id = $1 AND user_id = $2',
        [mapId, userId]
      );
      await renumber(client, await floorIds(client, oldParentId), userId);
    }
  } else {
    const order = planFloorOrder(await floorIds(client, parentId), mapId, position);
    if (oldParentId !== parentId) {
      await client.query(
        'UPDATE game_maps SET parent_map_id = $1 WHERE id = $2 AND user_id = $3', [parentId, mapId, userId]
      );
    }
    await renumber(client, order, userId);
    if (oldParentId !== null && oldParentId !== parentId) {
      await renumber(client, await floorIds(client, oldParentId), userId);
    }
  }

  const maps = await selectLayout(client, { userId, playthroughId: map.playthrough_id });
  return { status: 200, body: { maps } };
}
