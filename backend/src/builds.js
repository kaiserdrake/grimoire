// Character builds: schema, input validation and the plain-markdown form used when
// a note is shared as raw text. Pure helpers only (no db.js), so they can be
// unit-tested without a database. The data shape, the build data note parser and
// the totals are in buildShared.js.

import {
  MAX_LINKS, MISSING, NODE_FILLS, NO_FILL, SECTION_TYPES, STAT_COLUMNS, computeStats, emptyBuildData, formatModifier, formatNumber, formatSigned, nameKey,
  normalizeData, resolveNode, resolveSlot, resolveStat, skillName, spentPoints,
} from './buildShared.js';

export { emptyBuildData, normalizeData, parseBuildNote } from './buildShared.js';

export const BUILD_DDL = [
  `CREATE TABLE IF NOT EXISTS game_builds (
     id          SERIAL PRIMARY KEY,
     game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
     user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name        TEXT NOT NULL,
     subtitle    TEXT NOT NULL DEFAULT '',
     data        JSONB NOT NULL DEFAULT '{"version":3,"noteId":null,"sections":[]}'::jsonb,
     created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  'CREATE INDEX IF NOT EXISTS idx_game_builds_game_user ON game_builds (game_id, user_id)',
  'CREATE INDEX IF NOT EXISTS idx_game_builds_user ON game_builds (user_id)',
];

// Keep the limits in step with frontend/src/utils/buildCalc.mjs (LIMITS).
export const LIMITS = {
  bytes: 256 * 1024,
  builds: 200, // per user and game
  name: 80, subtitle: 120,
  sections: 20, title: 60,
  stats: 100, statName: 60, suffix: 8, statColumns: STAT_COLUMNS,
  slots: 100, slotType: 40, itemName: 120, columns: 12, rows: 50,
  nodes: 200, nodeName: 60, mods: 20, unit: 4, links: MAX_LINKS, maxRank: 99,
  position: 4000, pointCap: 10000,
  value: 1e9,
};

const ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
const MAX_ID = 2147483647;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID_RE.test(v) && !RESERVED.has(v);

class Invalid extends Error {}
const fail = (message) => { throw new Invalid(message); };

// A string Postgres JSONB and TEXT accept: no NUL, no unpaired surrogates.
function text(v, what, max, { required = false } = {}) {
  if (v === undefined && !required) return '';
  if (typeof v !== 'string') fail(`${what} must be a string.`);
  if (v.includes('\u0000') || /\p{Surrogate}/u.test(v)) fail(`${what} has invalid characters.`);
  const out = v.trim();
  if (required && !out) fail(`${what} is required.`);
  // A character is at most two UTF-16 units: don't spread a huge string to count it.
  if (out.length > max * 2 || [...out].length > max) fail(`${what} must be at most ${max} characters.`);
  return out;
}

function number(v, what) {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > LIMITS.value) {
    fail(`${what} must be a number up to ${LIMITS.value}.`);
  }
  return v;
}

function integer(v, what, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) fail(`${what} must be a whole number from ${min} to ${max}.`);
  return v;
}

function list(v, what, max) {
  if (!Array.isArray(v)) fail(`${what} must be a list.`);
  if (v.length > max) fail(`At most ${max} ${what}.`);
  return v;
}

/** Objects with unique ids, each mapped by `shape(entry, id)`. */
function entries(v, what, max, shape) {
  const seen = new Set();
  return list(v, `${what}s`, max).map((e) => {
    if (!isObject(e)) fail(`Each ${what} must be an object.`);
    if (!isId(e.id)) fail(`Each ${what} needs a valid id.`);
    if (seen.has(e.id)) fail(`Duplicate ${what} id.`);
    seen.add(e.id);
    return shape(e, e.id);
  });
}

function attributes(s) {
  // Optional: one column is the default and is not stored.
  const columns = s.columns == null ? 1 : integer(s.columns, 'Stat columns', 1, LIMITS.statColumns);
  return {
    ...(columns > 1 ? { columns } : {}),
    stats: entries(s.stats, 'stat', LIMITS.stats, (x, id) => ({
      id,
      name: text(x.name, 'Stat name', LIMITS.statName, { required: true }),
      base: x.base === null ? null : number(x.base, 'Stat base value'), // null: from the build data note
      suffix: text(x.suffix, 'Stat suffix', LIMITS.suffix),
    })),
  };
}

function equipment(s) {
  const columns = integer(s.columns, 'Columns', 1, LIMITS.columns);
  // Optional: without it the grid has as many rows as its slots need.
  const rows = s.rows == null ? null : integer(s.rows, 'Rows', 1, LIMITS.rows);
  const cells = new Set();
  const slots = entries(s.slots, 'slot', LIMITS.slots, (x, id) => {
    const col = integer(x.col, 'Slot column', 0, columns - 1);
    const row = integer(x.row, 'Slot row', 0, (rows ?? LIMITS.rows) - 1);
    if (cells.has(`${col},${row}`)) fail('Two slots share a cell.');
    cells.add(`${col},${row}`);
    return {
      id,
      type: text(x.type, 'Slot type', LIMITS.slotType, { required: true }),
      col,
      row,
      item: text(x.item, 'Item name', LIMITS.itemName),
    };
  });
  // See normalizeData: the note an earlier shape chose for this section.
  return { columns, ...(rows ? { rows } : {}), slots, ...(s.oldNoteId == null ? {} : { oldNoteId: integer(s.oldNoteId, 'Old note', 1, MAX_ID) }) };
}

const modifiers = (v) => list(v, 'modifiers per skill', LIMITS.mods).map((m) => {
  if (!isObject(m)) fail('Each modifier must be an object.');
  return {
    stat: text(m.stat, 'Modifier stat', LIMITS.statName, { required: true }),
    value: number(m.value, 'Modifier value'),
    unit: text(m.unit, 'Modifier unit', LIMITS.unit),
  };
});

function skills(s) {
  const nodes = entries(s.nodes, 'skill', LIMITS.nodes, (x, id) => {
    // A slot names the skill picked for it, if any, and defines nothing itself.
    if (x.slot != null && typeof x.slot !== 'boolean') fail('A skill slot is true or false.');
    const slot = x.slot === true;
    if (slot && (x.max !== null || x.mods !== null)) fail('A skill slot has no maximum rank or modifiers of its own.');
    // max and mods are null together when the build data note defines the skill.
    const fromNote = x.max === null;
    if (fromNote && x.mods !== null) fail('A skill from the note has no modifiers of its own.');
    const max = fromNote ? null : integer(x.max, 'Maximum rank', 1, LIMITS.maxRank);
    // Optional, and only one of the named colours: it ends up in a style.
    const fill = x.fill == null || x.fill === '' ? null : x.fill;
    if (fill !== null && fill !== NO_FILL && !NODE_FILLS.includes(fill)) fail('Unknown skill colour.');
    return {
      id,
      name: text(x.name, 'Skill name', LIMITS.nodeName, { required: !slot }),
      x: integer(x.x, 'Skill position', 0, LIMITS.position),
      y: integer(x.y, 'Skill position', 0, LIMITS.position),
      rank: integer(x.rank, 'Rank', 0, max ?? LIMITS.maxRank),
      max,
      mods: fromNote ? null : modifiers(x.mods),
      ...(fill ? { fill } : {}),
      ...(slot ? { slot } : {}),
    };
  });
  const ids = new Set(nodes.map((n) => n.id));
  const pairs = new Set();
  const links = entries(s.links, 'link', LIMITS.links, (x, id) => {
    if (x.kind !== 'arrow' && x.kind !== 'line') fail('A link is an arrow or a line.');
    if (x.from === x.to || !ids.has(x.from) || !ids.has(x.to)) fail('A link joins two different skills.');
    const pair = JSON.stringify([x.from, x.to].sort());
    if (pairs.has(pair)) fail('Two skills are linked at most once.');
    pairs.add(pair);
    return { id, from: x.from, to: x.to, kind: x.kind };
  });
  // Both optional. Cards is the default style and is not stored.
  if (s.style != null && s.style !== 'cards' && s.style !== 'spheres') fail('Unknown tree style.');
  if (s.linkKind != null && s.linkKind !== 'line' && s.linkKind !== 'arrow') fail('Unknown link kind.');
  return {
    pointCap: integer(s.pointCap ?? 0, 'Point cap', 0, LIMITS.pointCap), nodes, links,
    ...(s.style === 'spheres' ? { style: 'spheres' } : {}),
    ...(s.linkKind ? { linkKind: s.linkKind } : {}),
  };
}

const SHAPES = { attributes, equipment, skills };

function checkData(data) {
  if (!isObject(data)) fail('data must be an object.');
  if (data.version !== 3) fail('Unsupported data version.');
  // Ownership of the note is checked when it is read, so a deleted note never blocks a save.
  const noteId = data.noteId == null ? null : integer(data.noteId, 'Build data note', 1, MAX_ID);
  const sections = entries(data.sections, 'section', LIMITS.sections, (s, id) => {
    if (!SECTION_TYPES.includes(s.type)) fail('Unknown section type.');
    if (s.width !== 'full' && s.width !== 'half') fail('A section is full or half width.');
    return { id, type: s.type, title: text(s.title, 'Section title', LIMITS.title), width: s.width, ...SHAPES[s.type](s) };
  });
  const out = { version: 3, noteId, sections };
  if (Buffer.byteLength(JSON.stringify(out)) > LIMITS.bytes) {
    fail(`This build is too large (max ${LIMITS.bytes / 1024} KB).`);
  }
  return out;
}

/**
 * {ok: true, value} | {ok: false, message}. Only known fields are returned.
 * Create (partial=false) needs a name; data defaults to an empty build. Patch
 * (partial=true) returns just the supplied fields and needs at least one.
 */
export function validateBuildInput(body, { partial = false } = {}) {
  try {
    if (!isObject(body)) fail('Body must be a JSON object.');
    const value = {};
    if (body.name !== undefined || !partial) value.name = text(body.name, 'Name', LIMITS.name, { required: true });
    if (body.subtitle !== undefined || !partial) value.subtitle = text(body.subtitle, 'Subtitle', LIMITS.subtitle);
    if (body.data !== undefined) value.data = checkData(body.data);
    else if (!partial) value.data = emptyBuildData();
    if (partial && !Object.keys(value).length) fail('Nothing to update.');
    return { ok: true, value };
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, message: err.message };
    throw err;
  }
}

// ── Raw note sharing ─────────────────────────────────────────────────────────
// ```build blocks are replaced with plain-markdown tables for readers that don't
// run Grimoire.

// Fenced blocks whose info string is `build`, also inside quotes and lists.
// Other fences are skipped whole, so an example inside ```` stays as written.
function findBuildBlocks(content) {
  const lines = String(content).split('\n');
  const blocks = [];
  let open = null;
  lines.forEach((line, i) => {
    if (!open) {
      const m = /^((?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?)(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ''));
      // A backtick fence can't have backticks in its info string (that's inline code).
      if (m && !(m[2][0] === '`' && m[3].includes('`'))) {
        open = {
          start: i, prefix: m[1], mark: m[2][0], size: m[2].length,
          build: m[3].trim().split(/\s+/)[0] === 'build', body: [],
        };
      }
      return;
    }
    const inner = line.replace(/\r$/, '').replace(/^(?:[ \t]*>)*[ \t]*/, '');
    const close = /^(`{3,}|~{3,})[ \t]*$/.exec(inner);
    if (close && close[1][0] === open.mark && close[1].length >= open.size) {
      if (open.build) blocks.push({ ...open, end: i });
      open = null;
    } else open.body.push(inner);
  });
  if (open?.build) blocks.push({ ...open, end: lines.length - 1 });
  return { lines, blocks };
}

// `id: 7` or a bare `7` (see parseBuildBlock in frontend/src/utils/embedBlocks.mjs).
function blockId(body) {
  let id = null;
  for (const line of body) {
    const m = /^(?:id\s*:\s*)?(\d+)$/i.exec(line.trim());
    if (m) id = Number(m[1]);
  }
  return id >= 1 && id <= MAX_ID ? id : null;
}

/** The build ids a note embeds. */
// Capped here, so a shared note can't make the server load more than it could show.
export const embeddedBuildIds = (content) => [...new Set(
  findBuildBlocks(content).blocks.map((b) => blockId(b.body)).filter(Boolean),
)].slice(0, MAX_EXPANDED);

// Plain text for a table cell or a line: names must not become markdown or HTML.
const plain = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
  .replace(/[\\`*_[\]<>|~!]/g, '\\$&').replace(/&/g, '&amp;');

const row = (cells) => `| ${cells.join(' | ')} |`;
const table = (head, align, rows) => [row(head), row(align), ...rows.map(row)];

function attributeTable(section, { stats }, noteId, note) {
  const shown = new Set();
  const rows = [];
  for (const stat of section.stats) {
    const total = stats.get(nameKey(stat.name));
    if (!total || shown.has(total)) continue;
    shown.add(total);
    const suffix = plain(total.suffix);
    const from = (kind) => {
      const sum = total.sources.filter((s) => s.kind === kind).reduce((n, s) => n + s.value, 0);
      return sum ? `${formatSigned(sum)}${suffix}` : '–';
    };
    const unread = !total.sources.some((s) => s.kind === 'base')
      && MISSING.includes(resolveStat(noteId, stat, note).status);
    rows.push([`${plain(total.name)}${unread ? ' (missing)' : ''}`, `${formatNumber(total.total)}${suffix}`,
      unread ? '–' : `${formatNumber(total.base)}${suffix}`, from('item'), from('skill')]);
  }
  return rows.length ? table(['Stat', 'Total', 'Base', 'Gear', 'Skills'], ['---', '---:', '---:', '---:', '---:'], rows) : [];
}

const modList = (mods, effects = []) => [...mods.map((m) => plain(formatModifier(m))), ...effects.map(plain)].join(', ') || '–';

// Only what the build uses is written out, never the rest of the note.
function equipmentTable(section, noteId, note) {
  const slots = [...section.slots].sort((a, b) => a.row - b.row || a.col - b.col);
  const rows = slots.map((slot) => {
    const { status, item } = resolveSlot(noteId, slot, note);
    if (status === 'empty') return [plain(slot.type), '–', '–', ''];
    if (!item) return [plain(slot.type), `${plain(slot.item)} (missing)`, '–', ''];
    return [plain(slot.type), plain(item.name), modList(item.mods, item.effects), plain(item.notes)];
  });
  return rows.length ? table(['Slot', 'Item', 'Modifiers', 'Notes'], ['---', '---', '---', '---'], rows) : [];
}

// A slot is written as the skill picked for it; what else could be picked is not.
function skillTable(section, noteId, note) {
  if (!section.nodes.length) return [];
  const name = new Map(section.nodes.map((n) => [n.id, plain(skillName(n))]));
  const rows = section.nodes.map((n) => {
    const skill = resolveNode(noteId, n, note);
    const requires = section.links.filter((l) => l.kind === 'arrow' && l.to === n.id).map((l) => name.get(l.from));
    return [
      `${name.get(n.id)}${MISSING.includes(skill.status) ? ' (missing)' : ''}`,
      `${n.rank} / ${skill.max ?? (skill.status === 'empty' ? '–' : '?')}`,
      modList(skill.mods, skill.effects), requires.join(', ') || '–', plain(skill.notes),
    ];
  });
  const lines = section.links.filter((l) => l.kind === 'line').map((l) => `${name.get(l.from)} – ${name.get(l.to)}`);
  const cap = section.pointCap ? ` / ${section.pointCap}` : '';
  return [`Points: ${spentPoints(section)}${cap}`, '',
    ...table(['Skill', 'Rank', 'Per rank', 'Requires', 'Notes'], ['---', '---:', '---', '---', '---'], rows),
    ...(lines.length ? ['', `Connected: ${lines.join(', ')}`] : [])];
}

/** `notes` is a Map noteId → { status: 'ok', catalog } of the build data notes the owner may read. */
export function buildToMarkdown({ name, subtitle, data }, notes = new Map()) {
  const current = normalizeData(data);
  const { noteId } = current;
  const note = notes.get(noteId) ?? (noteId ? { status: 'missing' } : undefined);
  const totals = computeStats(current, note);
  const out = [`**${plain(name)}**${subtitle ? ` · ${plain(subtitle)}` : ''}`];
  for (const section of current.sections) {
    const lines = section.type === 'attributes' ? attributeTable(section, totals, noteId, note)
      : section.type === 'equipment' ? equipmentTable(section, noteId, note)
        : skillTable(section, noteId, note);
    if (lines.length) out.push('', `*${plain(section.title) || 'Untitled'}*`, '', ...lines);
  }
  return out.join('\n');
}

// Blocks rewritten per note: bounds the size and cost of a shared raw note.
export const MAX_EXPANDED = 50;

/**
 * Replace each ```build block whose id is in `builds` (Map id → row) with its
 * tables. Other blocks are left exactly as written, so an id that is missing or
 * someone else's looks no different. The caller must only put the note owner's
 * builds, and build data notes, for the note's game in the maps.
 */
export function expandBuildBlocks(content, builds, notes = new Map()) {
  const { lines, blocks } = findBuildBlocks(content);
  const tables = new Map(); // id → markdown lines, built once however often it is embedded
  const known = blocks.filter((b) => builds.has(blockId(b.body))).slice(0, MAX_EXPANDED);
  for (const block of known.reverse()) {
    const id = blockId(block.body);
    if (!tables.has(id)) tables.set(id, buildToMarkdown(builds.get(id), notes).split('\n'));
    const next = block.prefix.replace(/[^>\s]/g, ' ');
    const replacement = tables.get(id).map((l, i) => (i ? `${next}${l}` : `${block.prefix}${l}`));
    // Blank lines keep the tables apart from the paragraphs around the block.
    const gap = next.trimEnd();
    if (block.start > 0 && lines[block.start - 1].trim() && !/[-*+.)][ \t]+$/.test(block.prefix)) replacement.unshift(gap);
    if (lines[block.end + 1]?.trim()) replacement.push(gap);
    lines.splice(block.start, block.end - block.start + 1, ...replacement);
  }
  return lines.join('\n');
}
