// ── Character builds: data shape, build data notes and totals ────────────────
// Used by the browser and, for shared raw notes, by the server. This file is
// kept byte-identical at frontend/src/utils/buildShared.mjs and
// backend/src/buildShared.js (a test compares them), so it imports nothing.
//
//   data = { version: 3, noteId, sections: [section] }   sections in display order
//   section = { id, type, title, width: 'full' | 'half' } plus, by type:
//     attributes  columns? (2 to STAT_COLUMNS; absent = one), stats: [{ id, name, base, suffix }]
//     equipment   columns, rows? (absent = as many as needed), slots: [{ id, type, col, row, item }], oldNoteId?
//     skills      pointCap, nodes: [{ id, name, x, y, rank, max, mods, fill?, slot? }],
//                 links: [{ id, from, to, kind: 'arrow' | 'line' }],
//                 style?: 'spheres' (absent = cards), linkKind? for new links
//   fill: one of NODE_FILLS, or 'none' over the note's default; absent = that default
//   mods = [{ stat, value, unit }]   matched to attribute stats by name
//
// noteId is the build data note, a note of the same game that lists attributes,
// items and skills; many builds can share one. The build keeps only what is its
// own: the names it uses, equipped items, ranks, layout and links.
//   stat.base === null             the value comes from the note
//   stat.base a number             set on this build (overrides the note's)
//   node.max === node.mods === null  the skill is defined by the note
// A node with `slot: true` is a skill slot: `name` is the skill picked for it from
// the note's "# Skills", or '' when empty (and then without ranks), and max ===
// mods === null. Position, links, fill and ranks are the slot's own.
// An arrow link means `to` requires `from`; a line only connects.
// oldNoteId: rows of an earlier shape chose a note per equipment section. One
// that differs from noteId is kept, so its items can still be traced.

export const SECTION_TYPES = ['attributes', 'equipment', 'skills'];
export const DEFAULT_COLUMNS = 6;
export const STAT_COLUMNS = 4; // the most an attributes section can show
export const MAX_ROWS = 50;
export const MAX_LINKS = 400; // per skill tree
// The optional fill of a skill node: a map pin colour or an element.
export const COLOR_FILLS = ['blue', 'red', 'green', 'yellow', 'purple', 'orange'];
export const ELEMENT_FILLS = ['fire', 'water', 'ice', 'lightning', 'earth', 'wind', 'nature', 'poison', 'light', 'dark'];
export const NODE_FILLS = [...COLOR_FILLS, ...ELEMENT_FILLS];
export const NO_FILL = 'none';
// How much of a build data note is read: lengths in characters. The note's help
// text (noteFormat.mjs) quotes these.
export const NOTE_LIMITS = {
  slotType: 40, statName: 60, attributeValue: 40, suffix: 8, itemName: 120, skillName: 60, maxRank: 99,
  modifier: 120, modifierName: 60, unit: 4, value: 1e9,
};

export const emptyBuildData = () => ({ version: 3, noteId: null, sections: [] });

// Text in here can be large and hostile (a shared note is rendered by the server),
// so every pattern must stay linear: collapse whitespace first, and never let a
// scan run past the next place the same pattern could start.

/** How names are compared: case and spacing don't matter. */
export const nameKey = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/ ?%/g, ' %').trim().toLowerCase();

/** At most `max` UTF-16 units, never cutting a surrogate pair in half. */
export function clip(s, max) {
  if (s.length <= max) return s;
  const last = s.charCodeAt(max - 1);
  return s.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

// ── Stored data ──────────────────────────────────────────────────────────────
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const objects = (v) => (Array.isArray(v) ? v.filter(isObject) : []);

const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

function normalizeNodes(list) {
  return objects(list).map(({ requires, fill, slot, ...n }) => {
    const fromNote = slot === true || n.max === null;
    const picked = typeof n.name === 'string' ? n.name : '';
    return {
      ...n, x: num(n.x), y: num(n.y), rank: slot === true && !picked ? 0 : num(n.rank),
      ...(slot === true ? { slot, name: picked } : {}),
      max: fromNote ? null : num(n.max, 1), mods: fromNote ? null : objects(n.mods),
      ...(NODE_FILLS.includes(fill) || fill === NO_FILL ? { fill } : {}),
    };
  });
}

// Links between existing, different nodes, one per pair. Rows of the previous
// shape kept prerequisites on the node instead.
function normalizeLinks(section) {
  const nodes = objects(section.nodes);
  const ids = new Set(nodes.map((n) => n.id));
  const links = Array.isArray(section.links) ? objects(section.links) : nodes.flatMap(
    (n) => (Array.isArray(n.requires) ? n.requires : []).map((from) => ({ from, to: n.id })),
  );
  const pairs = new Set();
  const out = [];
  for (const { id, from, to, kind } of links) {
    if (out.length === MAX_LINKS) break; // more could not be saved
    const pair = JSON.stringify([from, to].sort());
    if (from === to || !ids.has(from) || !ids.has(to) || pairs.has(pair)) continue;
    pairs.add(pair);
    out.push({ id: typeof id === 'string' ? id : `l${out.length + 1}`, from, to, kind: kind === 'line' ? 'line' : 'arrow' });
  }
  return out;
}

function normalizeSection(s, noteId) {
  const base = { id: s.id, type: s.type, title: typeof s.title === 'string' ? s.title : '', width: s.width === 'half' ? 'half' : 'full' };
  if (s.type === 'attributes') {
    const columns = Number.isInteger(s.columns) ? Math.min(STAT_COLUMNS, s.columns) : 1;
    return {
      ...base, ...(columns > 1 ? { columns } : {}),
      stats: objects(s.stats).map((x) => ({ ...x, base: x.base === null ? null : num(x.base) })),
    };
  }
  if (s.type === 'equipment') {
    const old = noteNumber(s.noteId) ?? noteNumber(s.oldNoteId);
    const slots = objects(s.slots);
    // A set number of rows never hides a slot.
    const rows = Number.isInteger(s.rows) && s.rows > 0
      ? Math.min(MAX_ROWS, slots.reduce((max, x) => Math.max(max, num(x.row) + 1), s.rows)) : 0;
    return {
      ...base, columns: s.columns || DEFAULT_COLUMNS, ...(rows ? { rows } : {}), slots,
      ...(old && old !== noteId ? { oldNoteId: old } : {}),
    };
  }
  return {
    ...base, pointCap: s.pointCap || 0, nodes: normalizeNodes(s.nodes), links: normalizeLinks(s),
    ...(s.style === 'spheres' ? { style: 'spheres' } : {}),
    ...(s.linkKind === 'line' || s.linkKind === 'arrow' ? { linkKind: s.linkKind } : {}),
  };
}

const noteNumber = (v) => (Number.isInteger(v) && v > 0 && v <= 2147483647 ? v : null);

// Rows from the first, unreleased shape: stats, slots and built-in items. Brought
// within today's limits, or the next edit could not be saved.
function fromVersion1(d) {
  const text = (v, max, fallback = '') => clip(typeof v === 'string' ? v.trim() : '', max).trim() || fallback;
  const sections = [];
  const stats = objects(d.stats).slice(0, 100).map((s, i) => ({
    id: `s${i + 1}`, name: text(s.name, 60, 'Stat'), base: num(s.base), suffix: text(s.suffix, 8),
  }));
  if (stats.length) sections.push({ id: 'sec1', type: 'attributes', title: 'Attributes', stats });
  const slots = objects(d.slots).slice(0, 100).map((s, i) => ({
    id: `sl${i + 1}`,
    type: text(s.name, 40, 'Slot'),
    col: i % DEFAULT_COLUMNS,
    row: Math.floor(i / DEFAULT_COLUMNS),
    item: text(d.items?.[d.equipped?.[s.id]]?.name, 120),
  }));
  if (slots.length) sections.push({ id: 'sec2', type: 'equipment', title: 'Equipment', slots });
  return sections;
}

/** Any stored value as current data with every field present; never throws. */
export function normalizeData(raw) {
  const d = isObject(raw) ? raw : {};
  const sections = Array.isArray(d.sections) ? objects(d.sections) : fromVersion1(d);
  // The previous shape chose a note per equipment section.
  const noteId = noteNumber(d.noteId) ?? sections.map((s) => noteNumber(s.noteId)).find(Boolean) ?? null;
  return {
    version: 3,
    noteId,
    sections: sections.filter((s) => SECTION_TYPES.includes(s.type)).map((s) => normalizeSection(s, noteId)),
  };
}

export const sectionsOfType = (data, type) => data.sections.filter((s) => s.type === type);

// ── Numbers and modifiers ────────────────────────────────────────────────────
export const round = (n) => Math.round(n * 1000) / 1000; // 0.1 + 0.2 → 0.3
export const formatNumber = (n) => String(round(n));
export const formatSigned = (n) => (round(n) > 0 ? `+${formatNumber(n)}` : formatNumber(n));
export const formatModifier = (m) => `${m.stat} ${formatSigned(m.value)}${m.unit || ''}`;

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)`;
// "Int +5", "Crit % +2", "Cold damage +10%", "Armor 5"
const NAME_FIRST = new RegExp(String.raw`^(.*?[^\s+\-−\d.,])(?:\s*(\+)|\s+([\-−])|\s+)\s*${NUMBER}\s*(%|[A-Za-z]{1,${NOTE_LIMITS.unit}})?$`);
// "+5 Int", "+10% Cold damage"
const VALUE_FIRST = new RegExp(String.raw`^([+\-−])?\s*${NUMBER}\s*(%)?\s+(\D.*)$`);

/**
 * "Int +5, Crit % +2" → { mods: [{stat, value, unit}], rest: [] }. Anything that
 * isn't a number for a named stat is returned as written in `rest`.
 */
export function parseModifiers(text) {
  const mods = [];
  const rest = [];
  for (const part of String(text ?? '').split(/,(?!\d{3}(?!\d))|;/)) {
    const piece = part.replace(/\s+/g, ' ').trim();
    if (!piece) continue;
    // Longer than any "name +value unit"; this also bounds what the two patterns cost.
    if (piece.length > NOTE_LIMITS.modifier) { rest.push(piece); continue; }
    let stat; let sign; let digits; let unit;
    let m = NAME_FIRST.exec(piece);
    if (m) [, stat, , sign, digits, unit] = m;
    else if ((m = VALUE_FIRST.exec(piece))) [, sign, digits, unit, stat] = m;
    const value = m ? Number(digits.replace(/,/g, '')) * (sign === '-' || sign === '−' ? -1 : 1) : NaN;
    const name = stat?.replace(/:$/, '').trim();
    if (name && name.length <= NOTE_LIMITS.modifierName && Math.abs(value) <= NOTE_LIMITS.value) mods.push({ stat: name, value, unit: unit || '' });
    else rest.push(piece);
  }
  return { mods, rest };
}

// ── Build data notes ─────────────────────────────────────────────────────────
//   # Attributes
//   - Int: 45
//   - Crit %: 12%
//
//   # Items
//   ## Ring
//   - Sapphire Band: Int +5, Crit % +2
//     Indented lines are the item's notes.
//     ![](/uploads/…/band.png)        an image is its icon
//
//   # Skills
//   ## Frost                          optional groups, only to organize the list
//   - Frost Bolt (max 5, Ice): Cold damage +5%
//     Indented lines describe the skill. Without "max N" it has one rank. A fill
//     name in the brackets is its colour.
//
// Headings before and between those three are slot types, so a note with only
// "## Ring" headings is a list of items.

// The URL may hold one level of brackets: "a_(1).png".
export const IMAGE = /!\[[^\[\]]*\]\(\s*<?((?=[^)\s<>\[])[^()\s<>\[]*(?:\([^()\s\[]*\)[^()\s<>\[]*)*)>?(?:\s+"[^"]*")?\s*\)/g;
export const ICON_URL = /^(?:https?:\/\/|\/uploads\/)/i;
const PARTS = ['attributes', 'items', 'skills'];
// The bracket after a skill's name: "(max 5)", "(max 5, Ice)" or "(Ice)".
const SKILL_TAG = / ?\(([^()]{0,60})\)$/;
const MAX_RANK = /^max\s+(\d{1,3})$/i;
const ATTRIBUTE_VALUE = new RegExp(String.raw`^([+\-−])?\s*${NUMBER}\s*(%|[A-Za-z]{1,${NOTE_LIMITS.suffix}})?$`);

const plainText = (s) => s
  .replace(/:(?:icon|btn)\[[^\[\]]*\]/g, '')
  .replace(/\[([^\[\]]*)\]\([^()\[]*(?:\([^()\[]*\)[^()\[]*)*\)/g, '$1')
  .replace(/\*\*|__|`|~~/g, '')
  .replace(/\s+/g, ' ')
  .replace(/(^|[\s(])([*_])([^\s*_](?:[^*_]*[^\s*_])?)\2(?=$|[\s.,;:!?)])/g, '$1$3')
  .trim();

// "Ring ##" → "Ring". By hand: a pattern for the closing hashes backtracks.
function headingText(s) {
  const text = s.trimEnd();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end -= 1;
  return end < text.length && (end === 0 || /\s/.test(text[end - 1])) ? text.slice(0, end).trimEnd() : text;
}

// Any other bracket, as in "Guard (Passive)", is part of the name.
function skillTag(name) {
  const tag = SKILL_TAG.exec(name);
  const parts = tag ? tag[1].split(',').map((p) => p.trim()).filter(Boolean) : [];
  const max = parts.map((p) => MAX_RANK.exec(p)).find(Boolean)?.[1];
  const others = parts.filter((p) => !MAX_RANK.test(p));
  const fill = others.map((p) => p.toLowerCase()).find((p) => NODE_FILLS.includes(p));
  if (!max && !(fill && parts.length === 1)) return { name, max: 1 };
  const unknown = others.find((p) => !NODE_FILLS.includes(p.toLowerCase()));
  return {
    name: name.slice(0, tag.index).trim(),
    max: Math.min(NOTE_LIMITS.maxRank, Math.max(1, Number(max ?? 1))),
    ...(fill ? { fill } : {}),
    ...(unknown ? { unknownFill: clip(unknown, 40) } : {}),
  };
}

// "12%" → { base: 12, suffix: '%' }; base null when there is no number to read.
function attributeValue(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  const m = t.length <= NOTE_LIMITS.attributeValue ? ATTRIBUTE_VALUE.exec(t) : null;
  const value = m ? Number(m[2].replace(/,/g, '')) * (m[1] === '-' || m[1] === '−' ? -1 : 1) : NaN;
  return Math.abs(value) <= NOTE_LIMITS.value ? { base: value, suffix: m[3] || '' } : { base: null, suffix: '' };
}

/**
 * What a note lists, each a Map by nameKey (the first of a name wins):
 *   attributes  { name, base, suffix }
 *   types       slot types: { name, items: [{ name, mods, effects, notes, icon }], byName }
 *   skills      { name, max, mods, effects, notes, fill?, unknownFill?, group? }
 *   groups      the "## " headings under "# Skills": name by nameKey. A skill's
 *               `group` is spelled as the first of them; names stay unique across groups.
 * Code blocks and frontmatter are skipped.
 *
 * `seen` is told where things are, by line, for editing (see noteCatalog.mjs):
 * { heading, line } for each "#" heading, { group, line } for each "##" heading
 * under "# Skills", { type, line } for each heading that is a slot type;
 * { skill, start, end } and { item, type, start, end } for each entry, and
 * { attribute, line }, duplicates too. Groups, types and attributes by nameKey.
 */
export function parseBuildNote(markdown, seen) {
  const attributes = new Map();
  const types = new Map();
  const skills = new Map();
  const groups = new Map();
  let group = ''; // the "##" heading the skills being read are under
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let part = 'items';
  let type = null;
  let entry = null; // the item or skill that indented lines belong to
  let fence = null;
  let first = 0; // the entry's lines
  let last = 0;
  let start = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0) start = end + 1;
  }

  const takeIcon = (text) => text.replace(IMAGE, (_, url) => {
    if (!entry.icon && ICON_URL.test(url)) entry.icon = url;
    return '';
  });
  const add = (map, key, value) => { if (!map.has(key)) map.set(key, value); };
  const close = () => {
    if (entry) {
      entry.notes = entry.notes.join('\n').trim();
      const key = nameKey(entry.name);
      if (part === 'skills') {
        const { icon, ...skill } = entry;
        add(skills, key, skill);
        seen?.({ skill, start: first, end: last });
      } else {
        if (!type.byName.has(key)) {
          type.byName.set(key, entry);
          type.items.push(entry);
        }
        seen?.({ item: entry, type: nameKey(type.name), start: first, end: last });
      }
    }
    entry = null;
  };

  for (let at = start; at < lines.length; at += 1) {
    const line = lines[at];
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      continue;
    }
    if (mark) { close(); fence = mark; continue; }

    const heading = /^ {0,3}(#{1,6})\s+([^]*)$/.exec(line);
    if (heading) {
      close();
      const level = heading[1].length;
      const name = clip(plainText(headingText(heading[2])), NOTE_LIMITS.slotType).trim();
      if (level === 1) {
        seen?.({ heading: nameKey(name), line: at });
        part = PARTS.includes(nameKey(name)) ? nameKey(name) : 'items';
        type = null;
        group = '';
        if (PARTS.includes(nameKey(name))) continue;
      }
      if (part === 'items' && level <= 2) {
        add(types, nameKey(name), { name, items: [], byName: new Map() });
        type = types.get(nameKey(name));
        seen?.({ type: nameKey(name), line: at });
      } else if (part === 'skills' && level === 2) {
        if (name) add(groups, nameKey(name), name);
        group = groups.get(nameKey(name)) ?? '';
        seen?.({ group: nameKey(name), line: at });
      }
      continue;
    }

    const bullet = /^ ?(?:[-*+]|\d{1,9}[.)])\s+([^]*)$/.exec(line);
    if (bullet) {
      close();
      if (part === 'items' && !type) continue;
      entry = { name: '', mods: [], effects: [], notes: [], icon: '' };
      first = last = at;
      const text = plainText(takeIcon(bullet[1].replace(/^\[[ xX]\]\s+/, '')));
      const colon = text.indexOf(':');
      let name = (colon < 0 ? text : text.slice(0, colon)).trim();
      const rest = colon < 0 ? '' : text.slice(colon + 1);
      if (part === 'attributes') {
        name = clip(name, NOTE_LIMITS.statName).trim();
        if (name) {
          add(attributes, nameKey(name), { name, ...attributeValue(rest) });
          seen?.({ attribute: nameKey(name), line: at });
        }
        entry = null;
        continue;
      }
      if (part === 'skills') {
        const { name: bare, ...tag } = skillTag(name);
        name = bare;
        Object.assign(entry, tag, group ? { group } : {});
      }
      entry.name = clip(name, part === 'skills' ? NOTE_LIMITS.skillName : NOTE_LIMITS.itemName).trim();
      const { mods, rest: effects } = parseModifiers(rest);
      entry.mods = mods;
      entry.effects = effects;
      if (!entry.name) entry = null;
      continue;
    }

    if (!entry) continue;
    if (!line.trim()) entry.notes.push('');
    else if (/^(?: {2,}|\t)/.test(line)) {
      const note = takeIcon(line.replace(/^(?: {2,4}|\t)/, '')).trimEnd();
      if (note.trim()) entry.notes.push(note);
      last = at;
    } else close();
  }
  close();
  return { attributes, types, skills, groups };
}

// ── What a build's entries resolve to ────────────────────────────────────────
// `note` is the build's data note: undefined | { status: 'loading' | 'ok' |
// 'missing' | 'error', catalog }. A status of 'no-note', 'loading',
// 'note-missing' or 'entry-missing' (and 'type-missing') says why something
// can't be read from it.
export const MISSING = ['no-note', 'note-missing', 'entry-missing', 'type-missing', 'no-number'];

function unread(noteId, note) {
  if (!noteId) return 'no-note';
  if (note?.catalog) return null;
  return !note || note.status === 'loading' ? 'loading' : 'note-missing';
}

/**
 * { status, base, suffix, noteBase }: 'note' (from the note), 'override' (set
 * here although the note has a value), 'manual' (only here), or why it can't be read.
 */
export function resolveStat(noteId, stat, note) {
  const listed = noteId ? note?.catalog?.attributes.get(nameKey(stat.name)) : undefined;
  const suffix = stat.suffix || listed?.suffix || '';
  if (stat.base !== null) {
    return { status: listed ? 'override' : 'manual', base: stat.base, suffix, noteBase: listed?.base ?? null };
  }
  let status = unread(noteId, note);
  if (!status) status = !listed ? 'entry-missing' : listed.base === null ? 'no-number' : 'note';
  return { status, base: status === 'note' ? listed.base : 0, suffix, noteBase: listed?.base ?? null };
}

/**
 * A slot: { status, item, items }. status is 'empty', 'ok' or why the equipped
 * item can't be shown. `items` are the choices, null without a matching heading.
 */
export function resolveSlot(noteId, slot, note) {
  const type = noteId ? note?.catalog?.types.get(nameKey(slot.type)) : undefined;
  const items = type?.items ?? null;
  const found = type?.byName.get(nameKey(slot.item));
  let status = 'empty';
  if (slot.item) status = unread(noteId, note) ?? (!items ? 'type-missing' : !found ? 'entry-missing' : 'ok');
  return { status, item: status === 'ok' ? found : null, items };
}

export const skillName = (node) => node.name || 'Empty slot';

/**
 * A skill node: { status, max, mods, effects, notes }. status is 'manual' (defined
 * on the build), 'note', 'empty' (a slot with nothing picked) or why it can't be
 * read. A slot's skill is only ever the note's.
 */
export function resolveNode(noteId, node, note) {
  if (node.max !== null) return { status: 'manual', max: node.max, mods: node.mods, effects: [], notes: '' };
  if (node.slot && !node.name) return { status: 'empty', max: null, mods: [], effects: [], notes: '' };
  const skill = noteId ? note?.catalog?.skills.get(nameKey(node.name)) : undefined;
  if (skill) {
    const { max, mods, effects, notes, fill, unknownFill } = skill;
    return { status: 'note', max, mods, effects, notes, fill, unknownFill };
  }
  return { status: unread(noteId, note) ?? 'entry-missing', max: null, mods: [], effects: [], notes: '' };
}

// ── Skills ───────────────────────────────────────────────────────────────────
export const spentPoints = (section) => section.nodes.reduce((sum, n) => sum + (n.rank || 0), 0);

/** The nodes an arrow points here from that have no rank yet. */
export const unmetRequirements = (section, node) => section.links
  .filter((l) => l.kind === 'arrow' && l.to === node.id)
  .map((l) => section.nodes.find((n) => n.id === l.from))
  .filter((n) => n && !n.rank);

// ── Totals ───────────────────────────────────────────────────────────────────
/** The stat a modifier counts towards, or undefined. A "%" modifier only counts towards a percent stat. */
export function matchStat(stats, mod) {
  const name = nameKey(mod.stat);
  const exact = stats.get(name);
  if (mod.unit !== '%' || name.endsWith('%')) return exact;
  return stats.get(`${name} %`) ?? (exact?.suffix === '%' ? exact : undefined);
}

/**
 * Totals over every section. Stats with the same name are one stat: the note's
 * base counts once, and values set on the build replace it (they add up).
 *   stats    Map nameKey → { name, suffix, base, total, bonus, sources }
 *   missing  stats, equipped items and skills that can't be read, so aren't counted
 *   loading  the note is still on its way
 */
export function computeStats(data, note) {
  const { noteId } = data;
  const stats = new Map();
  let missing = 0;
  let loading = false;
  const check = (status) => {
    if (status === 'loading') loading = true;
    else if (MISSING.includes(status)) missing += 1;
  };

  const attributes = sectionsOfType(data, 'attributes');
  const bases = new Map(); // nameKey → { set: [source], listed: source }
  for (const section of attributes) {
    for (const stat of section.stats) {
      const key = nameKey(stat.name);
      const { status, base, suffix } = resolveStat(noteId, stat, note);
      check(status);
      if (!stats.has(key)) stats.set(key, { name: stat.name, suffix, base: 0, sources: [] });
      stats.get(key).suffix ||= suffix;
      if (!bases.has(key)) bases.set(key, { set: [], listed: null });
      const source = {
        kind: 'base', key: `${section.id}:${stat.id}`, label: 'Base',
        detail: attributes.length > 1 ? section.title : undefined, value: base,
      };
      if (status === 'manual' || status === 'override') bases.get(key).set.push(source);
      else if (status === 'note') bases.get(key).listed ??= source;
    }
  }
  for (const [key, { set, listed }] of bases) {
    const row = stats.get(key);
    row.sources = set.length ? set : listed ? [listed] : [];
    row.base = round(row.sources.reduce((sum, s) => sum + s.value, 0));
  }

  const add = (mod, source, times = 1) => {
    const row = matchStat(stats, mod);
    if (row && mod.value) row.sources.push({ ...source, value: round(mod.value * times) });
  };
  for (const section of sectionsOfType(data, 'equipment')) {
    for (const slot of section.slots) {
      const { status, item } = resolveSlot(noteId, slot, note);
      check(status);
      item?.mods.forEach((mod, i) => add(mod, {
        kind: 'item', key: `${section.id}:${slot.id}:${i}`, label: item.name, detail: slot.type,
      }));
    }
  }
  for (const section of sectionsOfType(data, 'skills')) {
    for (const node of section.nodes) {
      const { status, max, mods } = resolveNode(noteId, node, note);
      check(status);
      // A slot keeps its ranks when the skill is swapped; only those the skill has count.
      const ranks = node.slot ? Math.min(node.rank, max ?? 0) : node.rank;
      if (!ranks) continue;
      mods.forEach((mod, i) => add(mod, {
        kind: 'skill', key: `${section.id}:${node.id}:${i}`, label: `${node.name} ×${ranks}`, detail: section.title,
      }, ranks));
    }
  }

  for (const row of stats.values()) {
    row.total = round(row.sources.reduce((sum, s) => sum + s.value, 0));
    row.bonus = round(row.total - row.base);
  }
  return { stats, missing, loading };
}
