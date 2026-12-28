// Reading and editing the entries of a build data note: skills, items and
// attributes. Pure: text in, text out.
//
// Only the lines of the touched entries change (another group or slot type moves
// them); every other byte of the note stays, headings, picture lines and line
// endings included. A result is returned only if reading it again shows exactly
// the intended entries and nothing else different, so a layout these edits can't
// handle is refused rather than damaged.
//
// An entry's `block` is its text as it was read: a change or delete is refused
// when the note's block is no longer that, so a newer change is never overwritten.

import {
  ICON_URL, IMAGE, NODE_FILLS, NOTE_LIMITS, nameKey, parseBuildNote, parseModifiers,
} from './buildShared.mjs';

export const LIMITS = {
  skillName: NOTE_LIMITS.skillName, itemName: NOTE_LIMITS.itemName, statName: NOTE_LIMITS.statName,
  group: NOTE_LIMITS.slotType, max: NOTE_LIMITS.maxRank, value: NOTE_LIMITS.attributeValue,
  mods: 100, modsText: 2000, description: 20000, icon: 2000,
};

const BULLET = /^( ?(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)([^]*)$/;
const TAG = /\(([^()]{0,60})\)\s*$/;
const MAX_PART = /^max\s+\d{1,3}$/i;
const INDENT = /^(?: {2,4}|\t)/;
const HEADING_LIKE = /^ {4}#{1,6}\s/; // see noteLines
// Pictures and icons before a name, which it doesn't include.
const LEADING = /^(?:\s*(?::(?:icon|btn)\[[^\[\]]*\]|!\[[^\[\]]*\]\([^()]*\)))+\s*/;
const SECTIONS = { skill: '# Skills', item: '# Items', attribute: '# Attributes' };
const WORDS = { skill: 'a skill', item: 'an item', attribute: 'an attribute' };

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const trimBlank = (s) => s.replace(/^\n+|\n+$/g, '');
const pictureOnly = (text) => Boolean(text.trim()) && !text.replace(IMAGE, '').trim();

/** What tells an entry apart: items by slot type and name, the rest by name. */
export const entryId = (kind, name, group = '') => (kind === 'item'
  ? `item:${nameKey(group)}\n${nameKey(name)}` : `${kind}:${nameKey(name)}`);

// Lines as the parser numbers them, each with its own ending.
function splitLines(text) {
  const parts = String(text ?? '').split(/(\r\n|\r|\n)/);
  const lines = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], end: parts[i + 1] ?? '' });
  return lines;
}
const joinLines = (lines) => lines.map((l) => l.text + l.end).join('');
const eolOf = (lines) => lines.find((l) => l.end)?.end ?? '\n';

function scan(content) {
  const entries = []; // skills and items
  const attributes = [];
  const headings = []; // "#"
  const groups = []; // "##" under "# Skills"
  const types = []; // the headings that are slot types
  const catalog = parseBuildNote(content, (found) => {
    if (found.skill || found.item) entries.push(found);
    else if ('attribute' in found) attributes.push(found);
    else if ('group' in found) groups.push(found);
    else if ('type' in found) types.push(found);
    else headings.push(found);
  });
  return { catalog, entries, attributes, headings, groups, types, lines: splitLines(content) };
}

const idOf = (found) => {
  if (found.skill) return entryId('skill', found.skill.name);
  return found.item ? entryId('item', found.item.name, found.type) : entryId('attribute', found.attribute);
};

// The one entry that lines of its kind read as.
function readBlock(kind, texts) {
  const read = parseBuildNote(`${SECTIONS[kind]}\n${kind === 'item' ? '## T\n' : ''}${texts.join('\n')}`);
  const all = kind === 'item' ? read.types.get('t')?.items ?? []
    : [...read[kind === 'skill' ? 'skills' : 'attributes'].values()];
  return all.length === 1 ? all[0] : undefined;
}

// An entry's first line as written: the marker, what precedes the name, the name,
// the bracket, what follows the colon and the pictures elsewhere on the line.
function readLine(kind, text, plainName) {
  const [, marker = '- ', body = ''] = BULLET.exec(text) ?? [];
  const leading = LEADING.exec(body)?.[0] ?? '';
  let core = body.slice(leading.length);
  const images = [...core.matchAll(IMAGE)].map((m) => m[0]);
  if (images.length) core = core.replace(IMAGE, '').replace(/ {2,}/g, ' ').trim();
  // The colon that ends the name is the first one after which the name reads as parsed.
  let head = core;
  let rest = '';
  for (let i = core.indexOf(':'); i >= 0; i = core.indexOf(':', i + 1)) {
    const before = core.slice(0, i);
    if (readBlock(kind, [`- ${leading}${before}`])?.name === plainName) {
      head = before;
      rest = core.slice(i + 1).trim();
      break;
    }
  }
  const tag = kind === 'skill' ? TAG.exec(head) : null;
  const parts = tag ? tag[1].split(',').map((p) => p.trim()).filter(Boolean) : [];
  const isTag = parts.some((p) => MAX_PART.test(p)) || (parts.length === 1 && NODE_FILLS.includes(parts[0].toLowerCase()));
  return {
    marker,
    leading,
    images,
    name: (isTag ? head.slice(0, tag.index) : head).trim(),
    hasMax: isTag && parts.some((p) => MAX_PART.test(p)),
    other: isTag ? parts.filter((p) => !MAX_PART.test(p) && !NODE_FILLS.includes(p.toLowerCase())) : [],
    rest,
  };
}

// An entry as the Library edits it.
function describe(found, { catalog, lines }) {
  const attribute = 'attribute' in found;
  const kind = attribute ? 'attribute' : found.skill ? 'skill' : 'item';
  const start = attribute ? found.line : found.start;
  const end = attribute ? found.line : found.end;
  const own = attribute ? readBlock(kind, [lines[start].text]) : found.skill ?? found.item;
  const rows = lines.slice(start, end + 1);
  const body = rows.slice(1).map((l) => l.text);
  const indent = INDENT.exec(body.find((l) => l.trim()) ?? '')?.[0] ?? '  ';
  const line = readLine(kind, rows[0].text, own.name);
  const group = kind === 'skill' ? own.group ?? '' : kind === 'item' ? catalog.types.get(found.type).name : '';
  const text = kind === 'item' ? body.filter((l) => !pictureOnly(l)) : body;
  return {
    kind,
    id: entryId(kind, own.name, group),
    name: own.name,
    group,
    ...(kind === 'skill' ? { max: own.max, fill: own.fill ?? '', unknownFill: own.unknownFill, hasMax: line.hasMax } : {}),
    ...(attribute ? { base: own.base, suffix: own.suffix } : { mods: own.mods, effects: own.effects, notes: own.notes }),
    ...(kind === 'item' ? { icon: own.icon } : {}),
    modsText: line.rest,
    description: trimBlank(text.map((l) => (!l.trim() ? '' : HEADING_LIKE.test(l) ? l.slice(4)
      : l.startsWith(indent) ? l.slice(indent.length) : l.replace(INDENT, ''))).join('\n')),
    block: joinLines(rows).replace(/(\r\n|\r|\n)$/, ''),
    indent,
    line,
    rows,
    start,
    end,
  };
}

/**
 * The note as the Library shows it: the first of each name, as the app reads it.
 * { skills, items, attributes } in note order, `groups` and `types` as their
 * headings spell them, and the names that are `repeated`.
 */
export function readCatalog(content) {
  const read = scan(content);
  const out = {
    skills: [],
    items: [],
    attributes: [],
    groups: [...read.catalog.groups.values()],
    types: [...read.catalog.types.values()].map((t) => t.name),
    repeated: [],
  };
  const seen = new Set();
  for (const found of [...read.entries, ...read.attributes]) {
    const entry = describe(found, read);
    if (seen.has(entry.id)) out.repeated.push(entry.name);
    else out[`${entry.kind}s`].push(entry);
    seen.add(entry.id);
  }
  return out;
}

const tidy = (f) => ({
  name: oneLine(f.name),
  group: oneLine(f.group),
  max: Number(f.max ?? 1),
  fill: f.fill || '',
  modsText: oneLine(f.modsText),
  description: trimBlank(String(f.description ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n')),
  icon: String(f.icon ?? '').trim(),
});

// The group or slot type a heading of this text reads as.
function readHeading(kind, name) {
  const read = parseBuildNote(`${SECTIONS[kind]}\n## ${name}\n- x`);
  return kind === 'skill' ? [...read.skills.values()][0]?.group : [...read.types.values()].find((t) => t.items.length)?.name;
}

/** Why an entry can't be saved, or ''. */
export function entryProblem(kind, fields) {
  const f = tidy(fields);
  const longest = LIMITS[kind === 'attribute' ? 'statName' : `${kind}Name`];
  const heading = kind === 'item' ? 'slot type' : 'group';
  if (!f.name) return `Give the ${kind} a name.`;
  if (f.name.length > longest) return `A name has at most ${longest} characters.`;
  if (f.name.includes(':')) return 'A name can’t contain “:”.';
  if (kind === 'attribute') return f.modsText.length > LIMITS.value ? `A value has at most ${LIMITS.value} characters.` : '';
  if (kind === 'skill') {
    if (!Number.isInteger(f.max) || f.max < 1 || f.max > LIMITS.max) return `Ranks go from 1 to ${LIMITS.max}.`;
    if (f.fill && !NODE_FILLS.includes(f.fill)) return 'Unknown colour.';
  } else if (!f.group) return 'Choose a slot type.';
  if (f.group.length > LIMITS.group) return `A ${heading} has at most ${LIMITS.group} characters.`;
  if (f.group && readHeading(kind, f.group) !== f.group) return `That ${heading} can’t be written as a heading. Leave out markdown symbols.`;
  if (f.modsText.length > LIMITS.modsText) return `Modifiers have at most ${LIMITS.modsText} characters.`;
  if (parseModifiers(f.modsText).mods.length > LIMITS.mods) return `An entry can modify at most ${LIMITS.mods} stats.`;
  if (f.description.length > LIMITS.description) return `A description has at most ${LIMITS.description} characters.`;
  if (/^\s*(?:`{3,}|~{3,})/m.test(f.description)) return 'A description can’t hold a code block.';
  if (kind === 'item' && f.icon && (f.icon.length > LIMITS.icon || !ICON_URL.test(f.icon)
    || readBlock('item', [`- x ![](${f.icon})`])?.icon !== f.icon)) {
    return 'An image address starts with http://, https:// or /uploads/ and has no spaces.';
  }
  return '';
}

// An entry's first line, keeping how the name was written when it still reads right.
function entryLine(kind, f, was) {
  const line = was?.line;
  const colour = f.fill ? capital(f.fill) : '';
  const extra = !f.fill && line ? line.other : [];
  const pictures = line?.images.length ? ` ${line.images.join(' ')}` : '';
  const write = (name, withMax) => {
    const tag = kind === 'skill' ? [withMax ? `max ${f.max}` : '', colour, ...extra].filter(Boolean).join(', ') : '';
    return `${line?.marker ?? '- '}${name}${tag ? ` (${tag})` : ''}${f.modsText ? `: ${f.modsText}` : ''}${pictures}`;
  };
  const names = [`${line?.leading ?? ''}${was && f.name === was.name ? line.name : f.name}`, f.name];
  const needsMax = kind === 'skill' && (f.max > 1 || Boolean(line?.hasMax) || extra.length > 0);
  for (const withMax of needsMax ? [true] : [false, true]) {
    for (const name of names) {
      const text = write(name, withMax);
      const read = readBlock(kind, [text]);
      if (read?.name === f.name && (kind !== 'skill' || (read.max === f.max && (read.fill ?? '') === f.fill))) return text;
    }
  }
  return null;
}

// The description's lines as they go into the note. Four spaces for one that
// would otherwise be read as a heading.
const noteLines = (description, indent) => (description
  ? description.split('\n').map((l) => (!l ? '' : `${/^ {0,3}#{1,6}\s/.test(l) ? '    ' : indent}${l}`)) : []);

// The rows with another icon, or none, where the first one was.
function withIcon(rows, url, indent) {
  for (let i = 0; i < rows.length; i += 1) {
    for (const found of rows[i].text.matchAll(IMAGE)) {
      if (!ICON_URL.test(found[1])) continue;
      const before = rows[i].text.slice(0, found.index);
      const after = rows[i].text.slice(found.index + found[0].length);
      let text;
      if (url) {
        const at = found[0].indexOf('](');
        text = `${before}${found[0].slice(0, at)}${found[0].slice(at).replace(found[1], () => url)}${after}`;
      } else text = before.trim() ? before.trimEnd() + after : before + after.trimStart();
      const out = [...rows];
      if (!url && i > 0 && !text.trim()) out.splice(i, 1);
      else out[i] = { ...rows[i], text };
      return out;
    }
  }
  return url ? [...rows, { text: `${indent}![](${url})`, end: '' }] : rows;
}

// An entry's rows with the given fields changed. Its first line and description
// are rewritten only if they changed.
function rewrite(was, given, eol) {
  const before = tidy(was);
  const f = tidy({ ...was, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) });
  const problem = entryProblem(was.kind, f);
  if (problem) return { error: problem };
  let [head] = was.rows;
  const inLine = was.kind === 'skill' ? ['name', 'max', 'fill', 'modsText'] : ['name', 'modsText'];
  if (inLine.some((k) => f[k] !== before[k])) {
    const text = entryLine(was.kind, f, was);
    if (!text) return { error: UNWRITABLE };
    head = { ...head, text };
  }
  let tail = was.rows.slice(1);
  if (f.description !== before.description) {
    // An item's picture lines aren't part of its description: they stay, above or
    // below the text as they were.
    const first = tail.findIndex((l) => l.text.trim() && !pictureOnly(l.text));
    const pictures = (from, to) => (was.kind === 'item' ? tail.slice(from, to).filter((l) => pictureOnly(l.text)) : []);
    const cutAt = first < 0 ? tail.length : first;
    tail = [...pictures(0, cutAt), ...noteLines(f.description, was.indent).map((text) => ({ text, end: eol })),
      ...pictures(cutAt)];
  }
  let rows = [head, ...tail];
  if (was.kind === 'item' && f.icon !== before.icon) rows = withIcon(rows, f.icon, was.indent);
  // The last line keeps the ending the old entry had.
  rows = rows.map((l, i) => ({ text: l.text, end: i === rows.length - 1 ? was.rows.at(-1).end : l.end || eol }));
  // The icon the entry must have afterwards; a rewritten description may name another.
  const icon = was.kind !== 'item' || (f.icon === before.icon && f.description !== before.description) ? undefined : f.icon;
  return { f, rows, icon };
}

// The lines of a new entry.
function newBlock(kind, f) {
  const head = entryLine(kind, f);
  if (!head) return null;
  return [head, ...noteLines(f.description, '  '), ...(kind === 'item' && f.icon ? [`  ![](${f.icon})`] : [])];
}

// The note's lines with `block` put where entries of this group go: after the last
// of that group or slot type (of those without one for ''), under a new "## " at
// the end of their section, or under a new "#" heading at the end of the note.
function insert(content, block, kind, group) {
  const { entries, attributes, headings, groups, types, lines } = scan(content);
  const eol = eolOf(lines);
  const text = joinLines(lines);
  const blank = (at) => at < 0 || !lines[at]?.text.trim();
  // A final newline leaves an empty last "line": not one of the note's.
  const total = lines.length - (lines.at(-1).text === '' && lines.length > 1 ? 1 : 0);
  const after = (line, marks) => marks.map((m) => m.line).filter((n) => n > line).reduce((a, b) => Math.min(a, b), total);
  // The line after the last written one from `head` up to `next`.
  const lastBefore = (head, next) => {
    let at = next - 1;
    while (at > head && blank(at)) at -= 1;
    return at + 1;
  };
  const section = (name) => headings.find((h) => h.heading === name);
  const skills = section('skills');
  let under;
  if (kind === 'attribute') under = section('attributes');
  else if (kind === 'item') under = types.find((t) => t.type === nameKey(group));
  else under = group ? groups.find((g) => g.group === nameKey(group)) : skills;

  let added = block;
  let at = total;
  if (under) {
    const next = after(under.line, [...headings, ...groups, ...types]);
    const ends = kind === 'attribute'
      ? attributes.filter((a) => a.line > under.line && a.line < next).map((a) => a.line)
      : entries.filter((e) => e.start > under.line && e.start < next && Boolean(e.skill) === (kind === 'skill')).map((e) => e.end);
    at = ends.length ? ends.at(-1) + 1 : lastBefore(under.line, next);
    // A blank line between a "#" heading, or text, and its first entry.
    if (!ends.length && !group) added = ['', ...block];
  } else if (kind === 'skill' && group && skills) {
    at = lastBefore(skills.line, after(skills.line, headings));
    added = ['', `## ${group}`, ...block];
  } else if (kind === 'item' && (section('items') || types.length)) {
    const from = (section('items') ?? types.at(-1)).line;
    at = lastBefore(from, after(from, headings.filter((h) => h.heading === 'attributes' || h.heading === 'skills')));
    added = ['', `## ${group}`, ...block];
  } else {
    if (!text) at = 0;
    added = [...(!text || blank(total - 1) ? [] : ['']), SECTIONS[kind], '', ...(group ? [`## ${group}`] : []), ...block];
  }
  const out = lines.slice(0, total).map((l) => ({ ...l }));
  if (!text) out.length = 0;
  const atEnd = at >= out.length;
  const finalEnd = !text || lines.at(-1).text === '';
  if (atEnd && out.length && !out.at(-1).end) out.at(-1).end = eol;
  out.splice(at, 0, ...added.map((t, i) => ({ text: t, end: atEnd && i === added.length - 1 && !finalEnd ? '' : eol })));
  return out;
}

// Without the lines from `start` to `end`.
function cut(lines, start, end) {
  const out = [...lines.slice(0, start), ...lines.slice(end + 1)];
  if (end === lines.length - 1 && start > 0 && !lines[end].end) out[out.length - 1] = { ...out.at(-1), end: '' };
  return out;
}

const lookup = (catalog, { kind, name, group }) => {
  if (kind === 'item') return catalog.types.get(nameKey(group))?.byName.get(nameKey(name));
  return catalog[kind === 'skill' ? 'skills' : 'attributes'].get(nameKey(name));
};

// Everything but the entries with these ids, as comparable text.
const outside = (catalog, ids, types, groups) => JSON.stringify([
  [...catalog.attributes].filter(([key]) => !ids.has(entryId('attribute', key))),
  types.map((key) => {
    const type = catalog.types.get(key);
    return type && [type.name, type.items.filter((i) => !ids.has(entryId('item', i.name, key)))];
  }),
  [...catalog.skills].filter(([key]) => !ids.has(entryId('skill', key))).sort(([a], [b]) => (a < b ? -1 : 1)),
  groups.map((key) => catalog.groups.get(key)),
]);

// Whether only the entries with these ids read differently, and no heading is gone.
function sameRest(before, after, ids) {
  const types = [...before.types.keys()];
  const groups = [...before.groups.keys()];
  return outside(before, ids, types, groups) === outside(after, ids, types, groups)
    // A new slot type holds only what was written.
    && [...after.types].every(([key, t]) => before.types.has(key)
      || t.items.every((i) => ids.has(entryId('item', i.name, key))));
}

const REFUSED = 'This note’s layout doesn’t allow that change to be made safely. Edit it in the Notes tab.';
const UNWRITABLE = 'That name or text can’t be written in a note so that it reads back the same. Leave out markdown symbols.';
const ICONS = 'That item has more than one picture, so its icon can’t be changed here. Edit it in the Notes tab.';
const changed = (name) => ({ error: `“${name}” changed in the note since it was read, so nothing was saved.`, conflict: true });
const gone = (name) => ({ error: `“${name}” is no longer in the note, so nothing was saved.`, conflict: true });
const said = ({ group, ...entry } = {}) => JSON.stringify(entry);

/**
 * Apply changes together, as one new text:
 *   { kind, add: fields }   a new entry
 *   { ref, fields }         change the entry `ref` (as read); only the fields given
 *   { ref, remove: true }
 * Fields: name, group, max, fill, modsText (an attribute's value), description, icon.
 * → { content } | { error, conflict? }: all of them, or nothing.
 */
export function applyChanges(content, changes) {
  const read = scan(content);
  const { catalog, lines } = read;
  const eol = eolOf(lines);
  const present = new Map(); // id → the entry the app reads
  const copies = new Map(); // id → how often the note lists it
  for (const found of [...read.entries, ...read.attributes]) {
    const id = idOf(found);
    if (!present.has(id)) present.set(id, found);
    copies.set(id, (copies.get(id) ?? 0) + 1);
  }
  const edits = []; // { start, end, rows? }: replaced, or cut out
  const inserts = []; // { kind, group, block }
  const written = []; // entries to read back
  const removed = []; // entries that should be gone
  const touched = new Set();

  for (const change of changes) {
    if (change.add) {
      const { kind } = change;
      const problem = entryProblem(kind, change.add);
      if (problem) return { error: problem };
      const f = tidy(change.add);
      const block = newBlock(kind, f);
      if (!block) return { error: UNWRITABLE };
      inserts.push({ kind, group: f.group, block });
      written.push({ kind, name: f.name, group: f.group, block, icon: f.icon || undefined, added: true });
      continue;
    }
    const { ref } = change;
    const found = present.get(ref.id);
    if (!found) return gone(ref.name);
    const was = describe(found, read);
    if (was.block !== ref.block) return changed(ref.name);
    if (touched.has(was.id)) return { error: REFUSED };
    touched.add(was.id);
    if (change.remove) {
      edits.push({ start: was.start, end: was.end });
      removed.push(was);
      continue;
    }
    const next = rewrite(was, change.fields, eol);
    if (next.error) return next;
    const { f, rows, icon } = next;
    const moved = was.kind !== 'attribute' && nameKey(f.group) !== nameKey(was.group);
    const group = moved ? f.group : was.group;
    const block = rows.map((l) => l.text);
    edits.push({ start: was.start, end: was.end, ...(moved ? {} : { rows }) });
    if (moved) inserts.push({ kind: was.kind, group: f.group, block });
    written.push({ kind: was.kind, name: f.name, group, block, icon, was: was.id });
    if (entryId(was.kind, f.name, group) !== was.id) removed.push(was);
  }

  // No two entries may end up with one name.
  const taken = new Set(present.keys());
  removed.forEach((e) => taken.delete(e.id));
  const claimed = new Set();
  for (const entry of written) {
    const id = entryId(entry.kind, entry.name, entry.group);
    if ((entry.was !== id && taken.has(id)) || claimed.has(id)) {
      const there = present.has(id) ? describe(present.get(id), read).name : entry.name;
      return {
        error: `The note already has ${WORDS[entry.kind]} called “${there}”${entry.kind === 'item' ? ` under “${entry.group}”` : ''}.`,
        ...(entry.added ? { conflict: true } : {}),
      };
    }
    claimed.add(id);
    touched.add(id);
  }

  // From the bottom up, so the line numbers above stay right.
  let out = lines;
  for (const { start, end, rows } of edits.sort((a, b) => b.start - a.start)) {
    out = rows ? [...out.slice(0, start), ...rows, ...out.slice(end + 1)] : cut(out, start, end);
  }
  let text = joinLines(out);
  const batches = new Map();
  for (const { kind, group, block } of inserts) {
    const key = `${kind}\n${nameKey(group)}`;
    if (!batches.has(key)) batches.set(key, { kind, group, block: [] });
    batches.get(key).block.push(...block);
  }
  for (const { kind, group, block } of batches.values()) text = joinLines(insert(text, block, kind, group));

  const after = parseBuildNote(text);
  if (!sameRest(catalog, after, touched)) return { error: REFUSED };
  for (const entry of written) {
    const now = lookup(after, entry);
    // It reads as its own lines do, in its group.
    if (!now || said(now) !== said(readBlock(entry.kind, entry.block))
      || (entry.kind === 'skill' && nameKey(now.group) !== nameKey(entry.group))) return { error: REFUSED };
    if (entry.icon !== undefined && now.icon !== entry.icon) return { error: entry.icon ? REFUSED : ICONS };
  }
  // Another entry of the same name, if the note has one, now counts.
  if (removed.some((e) => !claimed.has(e.id) && copies.get(e.id) === 1 && lookup(after, e))) return { error: REFUSED };
  return { content: text };
}
