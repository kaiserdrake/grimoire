// Map pin types ("categories"): validation, style string, legacy backfill and SQL helpers.
// Pure helpers plus functions that take a `client` / `db` ({ query(text, params) }) argument.
// This module must not import db.js, so it can be unit-tested without a database.

// ── Allowlists ───────────────────────────────────────────────────────────────
// Keep in sync with frontend/src/constants/pins.js (PIN_COLORS, PIN_TYPES ids).
// A parity table in test/mapCategories.test.js pins these values.
export const PIN_COLORS = ['blue', 'red', 'green', 'yellow', 'purple', 'orange'];
export const PIN_TYPE_IDS = ['treasure', 'quest', 'exclamation', 'question', 'battle', 'location'];

export const MAX_LABEL = 80;
export const MAX_GROUP = 60;
export const MAX_ZOOM = 800;
export const MAX_ID = 2147483647;
export const FALLBACK_ICON = 'location';
export const BACKFILL_MARKER = 'map_categories_from_settings';

const ATT_RE = /^att:([1-9]\d{0,8})$/;
const ID_RE = /^[1-9]\d{0,9}$/;
const LEGACY_KEY_RE = /^map_defaults_([0-9]{1,9})$/;

// Length in characters, as Postgres char_length counts them (code points, not UTF-16 units).
const charLen = (s) => [...s].length;
const clip = (s, n) => [...s].slice(0, n).join('');

// ── Small parsers ────────────────────────────────────────────────────────────
// Positive int <= 2^31-1 from a number or a plain digit string; otherwise null.
export function parseId(v) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && ID_RE.test(v)) n = Number(v);
  else return null;
  return Number.isInteger(n) && n >= 1 && n <= MAX_ID ? n : null;
}

// 'att:12' -> 12, anything else -> null.
export function iconAttachmentId(icon) {
  if (typeof icon !== 'string') return null;
  const m = ATT_RE.exec(icon);
  return m ? Number(m[1]) : null;
}

// 'map_defaults_42' -> 42, anything else (incl. ids over 9 digits, other keys) -> null.
export function parseLegacyKey(key) {
  if (typeof key !== 'string') return null;
  const m = LEGACY_KEY_RE.exec(key);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}

// ── Style string (mirrored in SQL below and in frontend/src/utils/mapCategories.mjs) ──
export function styleString({ color, icon }) {
  return typeof icon === 'string' && icon.startsWith('att:')
    ? `${color}:${FALLBACK_ICON}`
    : `${color}:${icon}`;
}

// SQL fragment for the same value; `alias` is a trusted identifier (never user input).
export function STYLE_SQL(alias) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) throw new Error('Invalid SQL alias');
  return `CASE WHEN ${alias}.icon LIKE 'att:%' THEN ${alias}.color || ':${FALLBACK_ICON}' `
    + `ELSE ${alias}.color || ':' || ${alias}.icon END`;
}

// ── Input validation ─────────────────────────────────────────────────────────
// Returns { ok, value, errors }. Unknown keys and sort_order are ignored.
// Create (partial=false): label required; color/icon default to blue/location,
// group_name '', trackable false, min_zoom 0 (the DB defaults). Patch (partial=true):
// only supplied known fields are validated and returned; none supplied is an error.
export function validateCategoryInput(body, { partial = false } = {}) {
  const errors = [];
  const value = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, value: {}, errors: ['Body must be a JSON object.'] };
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (has('label')) {
    if (typeof body.label !== 'string') errors.push('label must be a string.');
    else {
      const label = body.label.trim();
      if (label.length === 0) errors.push('label is required.');
      else if (charLen(label) > MAX_LABEL) errors.push(`label must be at most ${MAX_LABEL} characters.`);
      else value.label = label;
    }
  } else if (!partial) errors.push('label is required.');

  if (has('group_name')) {
    if (typeof body.group_name !== 'string') errors.push('group_name must be a string.');
    else {
      const g = body.group_name.trim();
      if (charLen(g) > MAX_GROUP) errors.push(`group_name must be at most ${MAX_GROUP} characters.`);
      else value.group_name = g;
    }
  } else if (!partial) value.group_name = '';

  if (has('color')) {
    if (typeof body.color !== 'string' || !PIN_COLORS.includes(body.color)) errors.push('Unknown color.');
    else value.color = body.color;
  } else if (!partial) value.color = 'blue';

  if (has('icon')) {
    if (typeof body.icon !== 'string' || !(PIN_TYPE_IDS.includes(body.icon) || iconAttachmentId(body.icon) !== null)) {
      errors.push('Unknown icon.');
    } else value.icon = body.icon;
  } else if (!partial) value.icon = FALLBACK_ICON;

  if (has('trackable')) {
    if (typeof body.trackable !== 'boolean') errors.push('trackable must be true or false.');
    else value.trackable = body.trackable;
  } else if (!partial) value.trackable = false;

  if (has('min_zoom')) {
    const z = body.min_zoom;
    if (typeof z !== 'number' || !Number.isInteger(z) || z < 0 || z > MAX_ZOOM) {
      errors.push(`min_zoom must be an integer from 0 to ${MAX_ZOOM}.`);
    } else value.min_zoom = z;
  } else if (!partial) value.min_zoom = 0;

  if (partial && errors.length === 0 && Object.keys(value).length === 0) {
    errors.push('No updatable fields given.');
  }
  return { ok: errors.length === 0, value: errors.length === 0 ? value : {}, errors };
}

// ── Legacy map_defaults_<gameId> entries ─────────────────────────────────────
// Legacy shape: { label, category, color, icon, trackable, minZoom }.
// Returns the category fields, or null when the entry can't become a valid type.
export function normaliseLegacyDefault(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const { label, category, color, icon, trackable, minZoom } = entry;
  if (typeof label !== 'string') return null;
  const trimmed = label.trim();
  if (trimmed.length === 0) return null;
  if (typeof color !== 'string' || !PIN_COLORS.includes(color)) return null;
  if (typeof icon !== 'string' || !PIN_TYPE_IDS.includes(icon)) return null;
  return {
    label: clip(trimmed, MAX_LABEL),
    group_name: clip(String(category ?? '').trim(), MAX_GROUP),
    color,
    icon,
    trackable: trackable === true,
    min_zoom: typeof minZoom === 'number' && Number.isFinite(minZoom) && minZoom > 0
      ? Math.min(MAX_ZOOM, Math.round(minZoom))
      : 0,
  };
}

// ── PUT /api/maps/:mapId/pins/:pinId category rule ───────────────────────────
// Key absent  -> keep the current category.
// null        -> un-link.
// int         -> set (the route still checks ownership and game).
// anything else -> { ok:false }, the route answers 400 "Unknown pin type.".
export function resolvePinCategoryUpdate(bodyHasKey, bodyValue, currentCategoryId) {
  const current = currentCategoryId ?? null;
  if (!bodyHasKey) return { ok: true, action: 'keep', categoryId: current };
  if (bodyValue === null) return { ok: true, action: 'unlink', categoryId: null };
  const id = typeof bodyValue === 'number' ? parseId(bodyValue) : null;
  if (id === null) return { ok: false, error: 'Unknown pin type.' };
  return { ok: true, action: 'set', categoryId: id };
}

// ── Schema (run in order by runMigrations(); the DB test runs the same array) ─
export const MAP_CATEGORY_DDL = [
  `CREATE TABLE IF NOT EXISTS app_migrations (
     name       TEXT PRIMARY KEY,
     applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS map_categories (
     id          SERIAL PRIMARY KEY,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
     label       TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
     group_name  TEXT NOT NULL DEFAULT '' CHECK (char_length(group_name) <= 60),
     color       TEXT NOT NULL DEFAULT 'blue' CHECK (color ~ '^[a-z]{1,16}$'),
     icon        TEXT NOT NULL DEFAULT 'location'
                 CHECK (icon ~ '^[a-z]{1,32}$' OR icon ~ '^att:[1-9][0-9]{0,8}$'),
     trackable   BOOLEAN NOT NULL DEFAULT false,
     min_zoom    INTEGER NOT NULL DEFAULT 0 CHECK (min_zoom BETWEEN 0 AND 800),
     sort_order  INTEGER NOT NULL DEFAULT 0,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS map_categories_user_game_idx ON map_categories(user_id, game_id, sort_order)`,
  `ALTER TABLE map_pins ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES map_categories(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS map_pins_map_id_idx ON map_pins(map_id)`,
  `CREATE INDEX IF NOT EXISTS map_pins_category_id_idx ON map_pins(category_id)`,
  `CREATE INDEX IF NOT EXISTS game_maps_user_game_idx ON game_maps(user_id, game_id)`,
];

// ── Backfill from user_settings map_defaults_<gameId> (one shot, one transaction) ──
// `client` must be inside a transaction (db.js withTransaction). Settings are only read.
// Returns { skipped:true } or { skipped:false, categories, pinsLinked, entriesSkipped }.
export async function backfillMapCategories(client) {
  const marker = await client.query(
    'INSERT INTO app_migrations(name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING name',
    [BACKFILL_MARKER]
  );
  if (marker.rows.length === 0) return { skipped: true };

  const { rows } = await client.query(
    `SELECT us.user_id, g.id AS game_id, us.value
       FROM user_settings us
       JOIN games g ON g.user_id = us.user_id AND g.id::text = substring(us.key FROM 14)
      WHERE us.key ~ '^map_defaults_[0-9]{1,9}$' AND jsonb_typeof(us.value) = 'array'
        AND NOT EXISTS (SELECT 1 FROM map_categories c WHERE c.user_id = us.user_id AND c.game_id = g.id)
      ORDER BY us.user_id, g.id`
  );

  const ids = [];
  let entriesSkipped = 0;
  for (const row of rows) {
    const list = Array.isArray(row.value) ? row.value : [];
    let order = 0;
    for (const entry of list) {
      const n = normaliseLegacyDefault(entry);
      if (!n) { entriesSkipped++; continue; }
      order++;
      const ins = await client.query(
        `INSERT INTO map_categories (user_id, game_id, label, group_name, color, icon, trackable, min_zoom, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [row.user_id, row.game_id, n.label, n.group_name, n.color, n.icon, n.trackable, n.min_zoom, order]
      );
      ids.push(ins.rows[0].id);
    }
  }

  let pinsLinked = 0;
  if (ids.length > 0) {
    const link = await client.query(
      `WITH firsts AS (
         SELECT DISTINCT ON (user_id, game_id, color || ':' || icon) id, user_id, game_id, color || ':' || icon AS style
           FROM map_categories WHERE id = ANY($1::int[])
          ORDER BY user_id, game_id, color || ':' || icon, id)
       UPDATE map_pins p SET category_id = f.id
         FROM game_maps m, firsts f
        WHERE m.id = p.map_id AND f.user_id = m.user_id AND f.game_id = m.game_id
          AND p.category_id IS NULL AND p.color = f.style`,
      [ids]
    );
    pinsLinked = link.rowCount;
  }
  return { skipped: false, categories: ids.length, pinsLinked, entriesSkipped };
}

// Un-link pins whose colour no longer equals their type's style (written by an older build).
// The pin keeps its colour. Returns the number of pins un-linked.
export async function reconcileCategoryStyles(db) {
  const r = await db.query(
    `UPDATE map_pins p SET category_id = NULL
       FROM map_categories c
      WHERE p.category_id = c.id AND p.color IS DISTINCT FROM (${STYLE_SQL('c')})`
  );
  return r.rowCount;
}

// Recolour every pin of one type. Call inside the same transaction as the category UPDATE.
export async function restyleCategoryPins(db, categoryId, style) {
  const r = await db.query('UPDATE map_pins SET color = $2 WHERE category_id = $1', [categoryId, style]);
  return r.rowCount;
}

// Link the user's uncategorised pins (on maps of the type's game) whose colour equals the type's style.
// Returns { adopted }, { notFound:true } (no such type for this user) or { imageIcon:true }
// (image types can't adopt: `color:location` would catch unrelated pins).
export async function adoptUncategorisedPins(db, { userId, categoryId }) {
  const cat = await db.query(
    'SELECT id, icon FROM map_categories WHERE id = $1 AND user_id = $2',
    [categoryId, userId]
  );
  if (cat.rows.length === 0) return { notFound: true };
  if (iconAttachmentId(cat.rows[0].icon) !== null) return { imageIcon: true };
  const r = await db.query(
    `UPDATE map_pins p SET category_id = c.id
       FROM map_categories c, game_maps m
      WHERE c.id = $1 AND c.user_id = $2
        AND m.id = p.map_id AND m.user_id = c.user_id AND m.game_id = c.game_id
        AND p.category_id IS NULL AND p.color = (${STYLE_SQL('c')})`,
    [categoryId, userId]
  );
  return { adopted: r.rowCount };
}

// Categories in the response shape, ordered by sort_order, id. `id` narrows to one type.
// icon_url is the attachment's url for an 'att:<id>' icon of this user's game `icons` set, else NULL.
export async function selectCategories(db, { userId, gameId, id = null }) {
  const params = [userId, gameId];
  let idFilter = '';
  if (id !== null && id !== undefined) { params.push(id); idFilter = ' AND c.id = $3'; }
  const r = await db.query(
    `SELECT c.id, c.game_id, c.label, c.group_name, c.color, c.icon, a.url AS icon_url,
            c.trackable, c.min_zoom, c.sort_order,
            COUNT(p.id)::int AS pin_count,
            (COUNT(p.id) FILTER (WHERE p.found))::int AS found_count
       FROM map_categories c
       LEFT JOIN game_attachments a
         ON c.icon LIKE 'att:%' AND a.id::text = substring(c.icon FROM 5)
        AND a.user_id = c.user_id AND a.game_id = c.game_id AND a.set_type = 'icons'
       LEFT JOIN map_pins p ON p.category_id = c.id
      WHERE c.user_id = $1 AND c.game_id = $2${idFilter}
      GROUP BY c.id, a.url
      ORDER BY c.sort_order, c.id`,
    params
  );
  return r.rows;
}

// A pin's stored style: "<color>" (old pins) or "<color>:<icon>", both from the allowlists.
// Used to validate the colour a client sends for an uncategorised pin.
export function isValidPinStyle(s) {
  if (typeof s !== 'string') return false;
  const [color, icon, ...rest] = s.split(':');
  if (rest.length) return false;
  if (!PIN_COLORS.includes(color)) return false;
  return icon === undefined || PIN_TYPE_IDS.includes(icon);
}
