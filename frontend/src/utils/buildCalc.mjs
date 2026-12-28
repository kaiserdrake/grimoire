// ── Character builds: editing ─────────────────────────────────────────────────
// Pure edits for the editor and the ```build embed (no React). The data shape,
// the build data note parser and the totals are in buildShared.mjs; the server's limits
// are in backend/src/builds.js. Every edit returns new data, or the same object
// when there is nothing to do.

import {
  DEFAULT_COLUMNS, MAX_LINKS, MAX_ROWS, NODE_FILLS, NO_FILL, NOTE_LIMITS, STAT_COLUMNS, formatModifier, nameKey,
  sectionsOfType,
} from './buildShared.mjs';

export * from './buildShared.mjs';

export const LIMITS = {
  name: 80, subtitle: 120,
  sections: 20, title: 60,
  stats: 100, statName: NOTE_LIMITS.statName, suffix: NOTE_LIMITS.suffix, statColumns: STAT_COLUMNS,
  slots: 100, slotType: NOTE_LIMITS.slotType, itemName: NOTE_LIMITS.itemName, columns: 12, rows: MAX_ROWS,
  nodes: 200, nodeName: NOTE_LIMITS.skillName, mods: 20, links: MAX_LINKS, maxRank: NOTE_LIMITS.maxRank,
  position: 4000, pointCap: 10000,
  value: NOTE_LIMITS.value,
};

export const NODE_SIZE = { w: 140, h: 76 };
const GRID = 10; // skill nodes snap to this

export const SECTION_LABELS = { attributes: 'Attributes', equipment: 'Equipment', skills: 'Skill tree' };

/** A typed value as a number within the limits, or null while it isn't one yet. */
export function parseValue(text) {
  const t = String(text ?? '').trim();
  const n = t ? Number(t) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= LIMITS.value ? n : null;
}

export function nextId(ids, prefix) {
  let max = 0;
  for (const id of ids) {
    const m = new RegExp(`^${prefix}(\\d+)$`).exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const patchById = (list, id, patch) => list.map((x) => (x.id === id ? { ...x, ...patch } : x));

function moveById(list, id, delta) {
  const from = list.findIndex((x) => x.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

// ── Sections ─────────────────────────────────────────────────────────────────
function mapSection(data, sectionId, change) {
  let changed = false;
  const sections = data.sections.map((s) => {
    if (s.id !== sectionId) return s;
    const next = change(s);
    if (next !== s) changed = true;
    return next;
  });
  return changed ? { ...data, sections } : data;
}

export function addSection(data, type) {
  if (data.sections.length >= LIMITS.sections) return data;
  const taken = new Set(data.sections.map((s) => nameKey(s.title)));
  const base = SECTION_LABELS[type];
  let title = base;
  for (let n = 2; taken.has(nameKey(title)); n += 1) title = `${base} ${n}`;
  const content = {
    attributes: { stats: [] },
    equipment: { columns: DEFAULT_COLUMNS, slots: [] },
    skills: { pointCap: 0, nodes: [], links: [] },
  }[type];
  const id = nextId(data.sections.map((s) => s.id), 'sec');
  return { ...data, sections: [...data.sections, { id, type, title, width: 'full', ...content }] };
}

export const updateSection = (data, id, patch) => mapSection(data, id, (s) => ({ ...s, ...patch }));

export const removeSection = (data, id) => ({ ...data, sections: data.sections.filter((s) => s.id !== id) });

export function moveSection(data, id, delta) {
  const sections = moveById(data.sections, id, delta);
  return sections === data.sections ? data : { ...data, sections };
}

// ── Attributes ───────────────────────────────────────────────────────────────
export const addStat = (data, sectionId, { name, base = 0, suffix = '' }) => mapSection(data, sectionId, (s) => ({
  ...s, stats: [...s.stats, { id: nextId(s.stats.map((x) => x.id), 's'), name, base, suffix }],
}));

/** The build's own attributes, items and skills all come from this note (or null). */
export const setNote = (data, noteId) => (data.noteId === noteId ? data : { ...data, noteId });

/** Stats for note attributes the build doesn't have yet, their values left to the note. */
export function addNoteStats(data, sectionId, names) {
  const have = new Set(sectionsOfType(data, 'attributes').flatMap((s) => s.stats).map((x) => nameKey(x.name)));
  return names.reduce((d, name) => {
    const count = d.sections.find((s) => s.id === sectionId)?.stats.length;
    if (have.has(nameKey(name)) || !(count < LIMITS.stats)) return d;
    have.add(nameKey(name));
    return addStat(d, sectionId, { name, base: null });
  }, data);
}

/**
 * Change a stat. A rename carries skill modifiers along, unless another stat has
 * the old name (they stay with it) or the new one (they would merge into it).
 * The data note is the user's own text and is left alone.
 */
export function updateStat(data, sectionId, statId, patch) {
  const before = data.sections.find((s) => s.id === sectionId)?.stats.find((x) => x.id === statId);
  if (!before) return data;
  const next = mapSection(data, sectionId, (s) => ({ ...s, stats: patchById(s.stats, statId, patch) }));
  if (patch.name === undefined || patch.name === before.name) return next;
  const count = (name) => sectionsOfType(data, 'attributes')
    .flatMap((s) => s.stats).filter((x) => nameKey(x.name) === nameKey(name)).length;
  const caseOnly = nameKey(patch.name) === nameKey(before.name);
  if (!caseOnly && (count(before.name) > 1 || count(patch.name) > 0)) return next;
  const carry = (n) => ({
    ...n, mods: n.mods && n.mods.map((m) => (nameKey(m.stat) === nameKey(before.name) ? { ...m, stat: patch.name } : m)),
  });
  return {
    ...next,
    sections: next.sections.map((s) => (s.type !== 'skills' ? s : { ...s, nodes: s.nodes.map(carry) })),
  };
}

export const removeStat = (data, sectionId, statId) => mapSection(data, sectionId, (s) => ({
  ...s, stats: s.stats.filter((x) => x.id !== statId),
}));

/** How many columns an attributes section shows its stats in, where there is room. */
export const setStatColumns = (data, sectionId, columns) => mapSection(data, sectionId, (s) => {
  const width = clamp(Math.round(columns), 1, LIMITS.statColumns);
  if (width === (s.columns ?? 1)) return s;
  const { columns: before, ...rest } = s;
  return width > 1 ? { ...rest, columns: width } : rest;
});

export const moveStat = (data, sectionId, statId, delta) => mapSection(data, sectionId, (s) => {
  const stats = moveById(s.stats, statId, delta);
  return stats === s.stats ? s : { ...s, stats };
});

// ── Equipment ────────────────────────────────────────────────────────────────
export const slotAt = (section, col, row) => section.slots.find((s) => s.col === col && s.row === row);

const rowLimit = (section) => section.rows ?? LIMITS.rows;

/** The first free cell, row by row; null when the grid is full. */
export function firstFreeCell(section) {
  for (let row = 0; row < rowLimit(section); row += 1) {
    for (let col = 0; col < section.columns; col += 1) {
      if (!slotAt(section, col, row)) return { col, row };
    }
  }
  return null;
}

export const gridRows = (section) => section.slots.reduce((max, s) => Math.max(max, s.row + 1), 0);

/** A new slot in the given cell, or the first free one if it is taken. */
export const addSlot = (data, sectionId, { type, col, row }) => mapSection(data, sectionId, (s) => {
  if (s.slots.length >= LIMITS.slots) return s;
  const cell = col < s.columns && row < rowLimit(s) && !slotAt(s, col, row) ? { col, row } : firstFreeCell(s);
  if (!cell) return s;
  const id = nextId(s.slots.map((x) => x.id), 'sl');
  return { ...s, slots: [...s.slots, { id, type, ...cell, item: '' }] };
});

/** Move a slot to a cell, swapping with whatever is there. */
export const moveSlot = (data, sectionId, slotId, col, row) => mapSection(data, sectionId, (s) => {
  const slot = s.slots.find((x) => x.id === slotId);
  if (!slot || col < 0 || col >= s.columns || row < 0 || row >= rowLimit(s)) return s;
  if (slot.col === col && slot.row === row) return s;
  const other = slotAt(s, col, row);
  let slots = patchById(s.slots, slotId, { col, row });
  if (other) slots = patchById(slots, other.id, { col: slot.col, row: slot.row });
  return { ...s, slots };
});

const mapSlot = (data, sectionId, slotId, patch) => mapSection(data, sectionId, (s) => ({
  ...s, slots: patchById(s.slots, slotId, patch),
}));

/** The equipped item is kept; if the new type doesn't list it, it shows as missing. */
export const setSlotType = (data, sectionId, slotId, type) => mapSlot(data, sectionId, slotId, { type });

export const equipItem = (data, sectionId, slotId, name) => mapSlot(data, sectionId, slotId, { item: name || '' });

export const removeSlot = (data, sectionId, slotId) => mapSection(data, sectionId, (s) => ({
  ...s, slots: s.slots.filter((x) => x.id !== slotId),
}));

// The section at a new size with every slot in a cell, or null when they can't
// all have one. Slots move only if they would fall outside.
function resized(section, columns, rows) {
  const { rows: before, ...rest } = section;
  const size = { ...rest, columns, ...(rows ? { rows } : {}) };
  if (section.slots.length > columns * rowLimit(size)) return null;
  const inside = (x) => x.col < columns && x.row < rowLimit(size);
  if (section.slots.every(inside)) return size;
  const order = [...section.slots].sort((a, b) => a.row - b.row || a.col - b.col);
  // One column is a list, so its reading order is kept.
  let next = { ...size, slots: columns === 1 ? [] : section.slots.filter(inside) };
  for (const slot of columns === 1 ? order : order.filter((x) => !inside(x))) {
    next = { ...next, slots: [...next.slots, { ...slot, ...firstFreeCell(next) }] };
  }
  return next;
}

/** Change the grid width. A set number of rows grows if the slots need it. */
export const setColumns = (data, sectionId, columns) => mapSection(data, sectionId, (s) => {
  const width = clamp(Math.round(columns), 1, LIMITS.columns);
  if (width === s.columns) return s;
  const rows = s.rows && Math.min(LIMITS.rows, Math.max(s.rows, Math.ceil(s.slots.length / width)));
  return resized(s, width, rows) ?? s;
});

/** Set the number of rows (0: as many as needed). Too few for the slots changes nothing. */
export const setRows = (data, sectionId, rows) => mapSection(data, sectionId, (s) => {
  const height = rows ? clamp(Math.round(rows), 1, LIMITS.rows) : undefined;
  return height === s.rows ? s : resized(s, s.columns, height) ?? s;
});

/** Slot types in reading order, each once. */
export function slotTypes(section) {
  const seen = new Map();
  for (const slot of [...section.slots].sort((a, b) => a.row - b.row || a.col - b.col)) {
    if (!seen.has(nameKey(slot.type))) seen.set(nameKey(slot.type), slot.type);
  }
  return [...seen.values()];
}

// Which icon a slot type gets; the first match wins, so "Weapon 2 / Shield" is a shield.
const SLOT_KINDS = [
  ['shield', /\b(shields?|bucklers?|off[ -]?hand)\b/],
  ['weapon', /\b(weapons?|swords?|blades?|bows?|axes?|staff|staves|daggers?|guns?|spears?|main[ -]?hand)\b/],
  ['headgear', /\b(head|headgear|helms?|helmets?|hats?|crowns?|hoods?|masks?)\b/],
  ['armor', /\b(armou?r|chest|body|torso|robes?|mail|breastplate)\b/],
  ['gloves', /\b(gloves?|gauntlets?|hands?|arms|bracers?)\b/],
  ['boots', /\b(boots?|shoes?|feet|foot|greaves|legs?)\b/],
  ['ring', /\brings?\b/],
  ['amulet', /\b(amulets?|necklaces?|neck|pendants?|charms?|talismans?)\b/],
];

export function slotKind(type) {
  const text = String(type ?? '').toLowerCase().replace(/[\d_]+/g, ' ');
  return SLOT_KINDS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'generic';
}

// ── Skill tree ───────────────────────────────────────────────────────────────
const snap = (n) => clamp(Math.round(n / GRID) * GRID, 0, LIMITS.position);

// Keeps a gap, so a new node never hides a neighbour's link handle.
const overlaps = (nodes, x, y) => nodes.some((n) =>
  Math.abs(n.x - x) < NODE_SIZE.w + 20 && Math.abs(n.y - y) < NODE_SIZE.h + 16);

const STEP = { x: NODE_SIZE.w + 40, y: NODE_SIZE.h + 24 };
const ACROSS = 4; // unattached nodes fill rows of this many

/** Where a new node goes: right of its parent, else the first free place in a grid; never on top of another. */
export function freeNodeSpot(nodes, parent) {
  if (parent) {
    const x = snap(parent.x + STEP.x);
    let y = parent.y;
    while (overlaps(nodes, x, y) && y < LIMITS.position) y += NODE_SIZE.h + 20;
    return { x, y: snap(y) };
  }
  for (let first = 0; 20 + (first + ACROSS - 1) * STEP.x <= LIMITS.position; first += ACROSS) {
    for (let y = 20; y <= LIMITS.position; y += STEP.y) {
      for (let col = first; col < first + ACROSS; col += 1) {
        const at = { x: snap(20 + col * STEP.x), y: snap(y) };
        if (!overlaps(nodes, at.x, at.y)) return at;
      }
    }
  }
  return { x: 20, y: 20 };
}

const mapTree = (data, sectionId, change) => mapSection(data, sectionId, (s) => {
  const next = change(s);
  return next ? { ...s, ...next } : s; // change() returns only the lists it altered
});

const mapNodes = (data, sectionId, change) => mapTree(data, sectionId, (s) => {
  const nodes = change(s.nodes);
  return nodes === s.nodes ? null : { nodes };
});

const newNodeId = (nodes) => nextId(nodes.map((n) => n.id), 'n');

/** The kind new links get: as chosen for the tree, else what suits its style. */
export const linkKindOf = (section) => section.linkKind ?? (section.style === 'spheres' ? 'line' : 'arrow');

/**
 * Create (no id) or update a node defined here: name, max and mods. A new node
 * with a parent gets an arrow from it.
 */
export const saveNode = (data, sectionId, node, parentId) => mapTree(data, sectionId, (section) => {
  const { nodes, links } = section;
  const max = clamp(Math.round(node.max) || 1, 1, LIMITS.maxRank);
  const fields = { name: node.name, max, mods: node.mods ?? [] };
  if (node.id) {
    return { nodes: nodes.map((n) => (n.id === node.id ? { ...n, ...fields, rank: Math.min(n.rank, max) } : n)) };
  }
  return appendNode(section, fields, parentId);
});

// A new node, with a link from its parent if it has one; null when the tree is full.
function appendNode(section, fields, parentId) {
  const { nodes, links } = section;
  if (nodes.length >= LIMITS.nodes) return null;
  const id = newNodeId(nodes);
  const parent = nodes.find((n) => n.id === parentId);
  return {
    nodes: [...nodes, { id, ...fields, rank: 0, ...freeNodeSpot(nodes, parent) }],
    links: parent && links.length < LIMITS.links
      ? [...links, { id: nextId(links.map((l) => l.id), 'l'), from: parent.id, to: id, kind: linkKindOf(section) }] : links,
  };
}

// ── Skill slots ──────────────────────────────────────────────────────────────
export const addSkillSlot = (data, sectionId, parentId) => mapTree(data, sectionId,
  (section) => appendNode(section, { name: '', max: null, mods: null, slot: true }, parentId));

/** What a slot can be set to: the skills the data note lists. */
export const skillChoices = (note) => [...note?.catalog?.skills.values() ?? []];

/** Pick a slot's skill, at one rank; '' empties it. Links and fill stay with the slot. */
export const setSlotSkill = (data, sectionId, nodeId, name) => mapNodes(data, sectionId, (nodes) => {
  const node = nodes.find((n) => n.id === nodeId);
  return !node?.slot || node.name === name ? nodes : patchById(nodes, nodeId, { name, rank: name ? 1 : 0 });
});

/**
 * Turn a node into a slot, or a slot back into its skill. A slot holds only what
 * the note lists: a skill defined on the build loses that definition (ask first,
 * see noteListsAs), and unless `catalog` lists its name the slot starts empty,
 * without ranks.
 * A slot must have a skill to become fixed.
 */
export function setSlot(data, sectionId, nodeId, on, catalog) {
  return mapNodes(data, sectionId, (nodes) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node || !!node.slot === on || (!on && !node.name)) return nodes;
    const { slot, ...fixed } = node;
    const keep = node.max === null || catalog?.skills.has(nameKey(node.name));
    const next = on
      ? { ...node, name: keep ? node.name : '', rank: keep ? node.rank : 0, max: null, mods: null, slot: true } : fixed;
    return nodes.map((n) => (n.id === nodeId ? next : n));
  });
}

/** Nodes for note skills no tree of the build has as a fixed skill; their definition stays in the note. */
export function addNoteSkills(data, sectionId, names) {
  const nodesNow = sectionsOfType(data, 'skills').flatMap((s) => s.nodes);
  const have = new Set(nodesNow.filter((n) => !n.slot).map((n) => nameKey(n.name)));
  return mapNodes(data, sectionId, (nodes) => {
    let next = nodes;
    for (const name of names) {
      if (have.has(nameKey(name)) || next.length >= LIMITS.nodes) continue;
      have.add(nameKey(name));
      next = [...next, { id: newNodeId(next), name, rank: 0, max: null, mods: null, ...freeNodeSpot(next) }];
    }
    return next;
  });
}

/** What a node is painted with: its own fill, else the note's for its skill; '' for none. */
export const nodeFill = (node, skill) => (node.fill === NO_FILL ? '' : node.fill || skill?.fill || '');

/** Colour a node; '' goes back to the note's colour, NO_FILL has none at all. */
export const setNodeFill = (data, sectionId, nodeId, fill) => mapNodes(data, sectionId, (nodes) => {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node || (node.fill ?? '') === fill || (fill && fill !== NO_FILL && !NODE_FILLS.includes(fill))) return nodes;
  const { fill: before, ...bare } = node;
  return nodes.map((n) => (n.id === nodeId ? (fill ? { ...bare, fill } : bare) : n));
});

/** Point a node whose note skill was renamed at another one; rank and links stay. */
export const renameNode = (data, sectionId, nodeId, name) => mapNodes(data, sectionId,
  (nodes) => patchById(nodes, nodeId, { name }));

// A node that takes the skill called `name` from the data note.
const picks = (name) => (node) => (node.slot === true || node.max === null) && nameKey(node.name) === nameKey(name);

/** Which skill trees of the build use the note's skill: [{ title, slots, nodes }]. */
export const skillUses = (data, name) => sectionsOfType(data, 'skills').flatMap((s) => {
  const used = s.nodes.filter(picks(name));
  const slots = used.filter((n) => n.slot).length;
  return used.length ? [{ title: s.title || SECTION_LABELS.skills, slots, nodes: used.length - slots }] : [];
});

/** After the note renamed a skill: the build's picks of it take the new name. */
export const renameSkillPicks = (data, from, to) => sectionsOfType(data, 'skills').reduce(
  (next, s) => mapNodes(next, s.id, (nodes) => (nodes.some(picks(from))
    ? nodes.map((n) => (picks(from)(n) && n.name !== to ? { ...n, name: to } : n)) : nodes)), data);

const holds = (type, name) => (slot) => nameKey(slot.type) === nameKey(type) && nameKey(slot.item) === nameKey(name);

/** The equipment sections with a slot of this type holding the item: [{ title, slots }]. */
export const itemUses = (data, type, name) => sectionsOfType(data, 'equipment').flatMap((s) => {
  const slots = s.slots.filter(holds(type, name)).length;
  return slots ? [{ title: s.title || SECTION_LABELS.equipment, slots }] : [];
});

/** After the note renamed an item: the slots holding it take the new name. */
export const renameItemPicks = (data, type, from, to) => sectionsOfType(data, 'equipment').reduce(
  (next, section) => section.slots.filter(holds(type, from)).reduce(
    (d, slot) => (slot.item === to ? d : equipItem(d, section.id, slot.id, to)), next), data);

/**
 * Where a node may be dragged: on the grid, and left of or above the canvas's
 * corner too, as long as the tree stays within the position limit once every node
 * has shifted to make it non-negative again.
 */
export function dragSpot(nodes, nodeId, x, y) {
  const axis = (value, key) => {
    const furthest = Math.max(0, ...nodes.filter((n) => n.id !== nodeId).map((n) => n[key]));
    const lowest = Math.ceil((furthest - LIMITS.position) / GRID) * GRID;
    return clamp(Math.round(value / GRID) * GRID, lowest, LIMITS.position) || 0; // never -0
  };
  return { x: axis(x, 'x'), y: axis(y, 'y') };
}

/**
 * Move a node. Past the left or top edge the canvas grows: every node of the tree
 * shifts right or down by `shift`, so no stored position is negative.
 * → { data, shift: { x, y } }
 */
export function placeNode(data, sectionId, nodeId, x, y) {
  let shift = { x: 0, y: 0 };
  const next = mapNodes(data, sectionId, (nodes) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return nodes;
    const at = dragSpot(nodes, nodeId, x, y);
    if (at.x === node.x && at.y === node.y) return nodes;
    shift = { x: Math.max(0, -at.x), y: Math.max(0, -at.y) };
    return nodes.map((n) => {
      const spot = n.id === nodeId ? at : n;
      return n.id === nodeId || shift.x || shift.y ? { ...n, x: spot.x + shift.x, y: spot.y + shift.y } : n;
    });
  });
  return { data: next, shift };
}

/**
 * Ranks stay within 0 and `max` (from the node or its note). A rank already
 * above it, after the note changed, can only go down. Taking a slot's last rank
 * away (or "−" on a skill it holds at none) empties the slot.
 */
export const addRank = (data, sectionId, nodeId, delta, max) => mapNodes(data, sectionId, (nodes) => {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return nodes;
  if (node.slot && node.name && delta < 0 && node.rank + delta <= 0) return patchById(nodes, nodeId, { name: '', rank: 0 });
  const top = Math.max(node.rank, Math.min(max ?? node.max ?? node.rank, LIMITS.maxRank));
  const rank = clamp(node.rank + delta, 0, top);
  return rank === node.rank ? nodes : patchById(nodes, nodeId, { rank });
});

export const removeNode = (data, sectionId, nodeId) => mapTree(data, sectionId, ({ nodes, links }) => ({
  nodes: nodes.filter((n) => n.id !== nodeId),
  links: links.filter((l) => l.from !== nodeId && l.to !== nodeId),
}));

// ── Links ────────────────────────────────────────────────────────────────────
export const linkBetween = (section, a, b) => section.links.find(
  (l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));

/** Join two nodes, by default with an arrow (`to` requires `from`). One link per pair. */
export const addLink = (data, sectionId, from, to, kind) => mapTree(data, sectionId, (s) => {
  const { nodes, links } = s;
  const exists = (id) => nodes.some((n) => n.id === id);
  if (from === to || !exists(from) || !exists(to) || linkBetween(s, from, to) || links.length >= LIMITS.links) return null;
  return { links: [...links, { id: nextId(links.map((l) => l.id), 'l'), from, to, kind: kind ?? linkKindOf(s) }] };
});

/** `patch` is { kind } and/or { from, to } to turn it around. */
export const updateLink = (data, sectionId, linkId, patch) => mapTree(data, sectionId, ({ links }) => ({
  links: patchById(links, linkId, patch),
}));

export const removeLink = (data, sectionId, linkId) => mapTree(data, sectionId, ({ links }) => ({
  links: links.filter((l) => l.id !== linkId),
}));

// ── A note from a build ──────────────────────────────────────────────────────
const statLine = (x) => (x.base === null ? `- ${x.name}` : `- ${x.name}: ${x.base}${x.suffix || ''}`);
/** A node's skill as a line of a data note. */
export const skillLine = (n) => {
  const mods = (n.mods ?? []).map(formatModifier).join(', ');
  // A slot's fill is the slot's own, not the skill's.
  const colour = !n.slot && NODE_FILLS.includes(n.fill) ? n.fill[0].toUpperCase() + n.fill.slice(1) : '';
  const tag = [n.max ? `max ${n.max}` : '', colour].filter(Boolean).join(', ');
  return `- ${n.name}${tag ? ` (${tag})` : ''}${mods ? `: ${mods}` : ''}`;
};

// The first of each name, in order.
const unique = (list) => {
  const seen = new Map();
  for (const x of list) if (!seen.has(nameKey(x.name))) seen.set(nameKey(x.name), x);
  return [...seen.values()];
};

// A new note shows the format under each heading. In a code block, so nothing in
// it is read; its "example" tag also keeps it out of a pasted import (noteImport.mjs).
const example = (...lines) => ['', '```example', 'Format example, not read. Write your entries outside this block.', ...lines, '```'];
const spaced = (lines) => (lines.length ? ['', ...lines] : []);

/** The text of a new build data note, listing what the build already has. */
export function seedBuildNote(data) {
  const all = (type, key) => sectionsOfType(data, type).flatMap((s) => s[key]);
  const types = unique(sectionsOfType(data, 'equipment').flatMap(slotTypes).map((name) => ({ name })));
  // Definitions first; then whatever a slot picked that nothing here defines.
  const skills = unique([
    ...all('skills', 'nodes').filter((n) => !n.slot),
    ...all('skills', 'nodes').filter((n) => n.slot && n.name),
  ]);
  return [
    'Data for character builds; several builds can use this note.',
    '',
    '# Attributes',
    ...example('- Example Stat: 10', '- Example Stat %: 5%'),
    ...spaced(unique(all('attributes', 'stats')).map(statLine)),
    '',
    '# Items',
    ...example(
      '## Slot type, such as Weapon',
      '- Example item: Example Stat +5, Example Stat % +2',
      '  A note on the item, indented by two spaces.',
      '  ![](image address)',
    ),
    ...types.flatMap((t) => ['', `## ${t.name}`]),
    '',
    '# Skills',
    ...example(
      '## Group name, optional',
      '- Example skill (max 5, Fire): Example Stat +2',
      '  A description, indented by two spaces.',
    ),
    ...spaced(skills.map(skillLine)),
    '',
  ].join('\n');
}

const sameMods = (a, b) => JSON.stringify(a.map((m) => [nameKey(m.stat), m.value, m.unit || '']))
  === JSON.stringify(b.map((m) => [nameKey(m.stat), m.value, m.unit || '']));

/** Whether the note lists a node's skill exactly as the node defines it. */
export function noteListsAs(catalog, node) {
  const skill = node.max === null ? null : catalog?.skills.get(nameKey(node.name));
  return Boolean(skill) && skill.max === node.max && sameMods(skill.mods, node.mods);
}

/**
 * Hand over to the note whatever it lists exactly as the build has it, so later
 * edits of the note apply. Stats sharing a name keep their own values.
 */
export function linkToNote(data, catalog) {
  const names = sectionsOfType(data, 'attributes').flatMap((s) => s.stats).map((x) => nameKey(x.name));
  const single = (name) => names.indexOf(name) === names.lastIndexOf(name);
  return {
    ...data,
    sections: data.sections.map((section) => {
      if (section.type === 'attributes') {
        return {
          ...section,
          stats: section.stats.map((x) => {
            const listed = catalog.attributes.get(nameKey(x.name));
            return single(nameKey(x.name)) && listed && listed.base === x.base && listed.suffix === (x.suffix || '')
              ? { ...x, base: null, suffix: '' } : x;
          }),
        };
      }
      if (section.type !== 'skills') return section;
      return {
        ...section,
        nodes: section.nodes.map((n) => {
          const next = noteListsAs(catalog, n) ? { ...n, max: null, mods: null } : n;
          if (n.slot || !n.fill || catalog.skills.get(nameKey(n.name))?.fill !== n.fill) return next;
          const { fill, ...plain } = next;
          return plain;
        }),
      };
    }),
  };
}

/** The line from one node to another, stopping at their borders. */
export function linkEnds(from, to) {
  const c = (n) => ({ x: n.x + NODE_SIZE.w / 2, y: n.y + NODE_SIZE.h / 2 });
  const a = c(from);
  const b = c(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // The share of the line, from each centre, that lies inside a node.
  const t = Math.min(0.5, Math.min(
    dx ? NODE_SIZE.w / 2 / Math.abs(dx) : Infinity,
    dy ? NODE_SIZE.h / 2 / Math.abs(dy) : Infinity,
  ));
  return { x1: a.x + dx * t, y1: a.y + dy * t, x2: b.x - dx * t, y2: b.y - dy * t };
}

/** The sphere of a node in the "spheres" style, within the node's box. */
export const ORB = { size: 44, x: NODE_SIZE.w / 2, y: 22 };

/** A link between sphere centres. An arrow stops short, so its head stays visible. */
export function orbEnds(from, to, arrow) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const cut = arrow && length ? Math.min(0.5, (ORB.size / 2 + 6) / length) : 0;
  const x1 = from.x + ORB.x;
  const y1 = from.y + ORB.y;
  return { x1, y1, x2: x1 + dx * (1 - cut), y2: y1 + dy * (1 - cut) };
}
