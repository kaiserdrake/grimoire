// Edits to the "# Skills" entries of a build data note. Pure: text in, text out.
//
// Only the lines of the touched entry change; every other byte of the note stays,
// line endings included. A result is returned only if reading it again shows
// exactly the intended skill and nothing else different, so a layout these edits
// can't handle is refused rather than damaged.
//
// An entry's `block` is its text as it was read: an edit or delete is refused when
// the note's block is no longer that, so a newer change is never overwritten.

import { NODE_FILLS, nameKey, parseBuildNote, parseModifiers } from './buildShared.mjs';

export const SKILL_LIMITS = { name: 60, max: 99, mods: 100, modsText: 2000, description: 20000 };

const BULLET = /^( ?(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)([^]*)$/;
const TAG = /\(([^()]{0,60})\)\s*$/;
const MAX_PART = /^max\s+\d{1,3}$/i;
const INDENT = /^(?: {2,4}|\t)/;
const HEADING_LIKE = /^ {4}#{1,6}\s/; // see noteLines
// Pictures and icons on a skill's line, which its name doesn't include.
const LEADING = /^(?:\s*(?::(?:icon|btn)\[[^\[\]]*\]|!\[[^\[\]]*\]\([^()]*\)))+\s*/;

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Lines as the parser numbers them, each with its own ending.
function splitLines(text) {
  const parts = String(text ?? '').split(/(\r\n|\r|\n)/);
  const lines = [];
  for (let i = 0; i < parts.length; i += 2) lines.push({ text: parts[i], end: parts[i + 1] ?? '' });
  return lines;
}
const joinLines = (lines) => lines.map((l) => l.text + l.end).join('');

function scan(content) {
  const entries = [];
  const headings = [];
  const catalog = parseBuildNote(content, (found) => (found.skill ? entries : headings).push(found));
  return { catalog, entries, headings, lines: splitLines(content) };
}

// A skill's line as written: the marker, the name, the bracket and what follows the colon.
function readLine(line, plainName) {
  const [, marker = '- ', body = ''] = BULLET.exec(line) ?? [];
  // The colon that ends the name is the first one after which the name reads as parsed.
  let head = body;
  let rest = '';
  for (let i = body.indexOf(':'); i >= 0; i = body.indexOf(':', i + 1)) {
    const before = body.slice(0, i);
    const read = [...parseBuildNote(`# Skills\n- ${before}`).skills.values()][0];
    if (read?.name === plainName) {
      head = before;
      rest = body.slice(i + 1).trim();
      break;
    }
  }
  const tag = TAG.exec(head);
  const parts = tag ? tag[1].split(',').map((p) => p.trim()).filter(Boolean) : [];
  const isTag = parts.some((p) => MAX_PART.test(p)) || (parts.length === 1 && NODE_FILLS.includes(parts[0].toLowerCase()));
  return {
    marker,
    name: (isTag ? head.slice(0, tag.index) : head).trim(),
    hasMax: isTag && parts.some((p) => MAX_PART.test(p)),
    other: isTag ? parts.filter((p) => !MAX_PART.test(p) && !NODE_FILLS.includes(p.toLowerCase())) : [],
    rest,
  };
}

function describe(found, lines) {
  const { skill, start, end } = found;
  const block = lines.slice(start, end + 1);
  const body = block.slice(1).map((l) => l.text);
  const indent = INDENT.exec(body.find((l) => l.trim()) ?? '')?.[0] ?? '  ';
  const line = readLine(block[0].text, skill.name);
  return {
    name: skill.name,
    max: skill.max,
    fill: skill.fill ?? '',
    unknownFill: skill.unknownFill,
    mods: skill.mods,
    effects: skill.effects,
    modsText: line.rest,
    description: body.map((l) => (!l.trim() ? '' : HEADING_LIKE.test(l) ? l.slice(4)
      : l.startsWith(indent) ? l.slice(indent.length) : l.replace(INDENT, ''))).join('\n'),
    block: joinLines(block).replace(/(\r\n|\r|\n)$/, ''),
    indent,
    line,
    start,
    end,
  };
}

/** The note's skills as the form edits them, the first of each name. */
export function listNoteSkills(content) {
  const { entries, lines } = scan(content);
  const names = new Set();
  return entries.flatMap((found) => {
    const key = nameKey(found.skill.name);
    if (names.has(key)) return [];
    names.add(key);
    return [describe(found, lines)];
  });
}

const tidy = (fields) => ({
  name: String(fields.name ?? '').replace(/\s+/g, ' ').trim(),
  max: Number(fields.max),
  fill: fields.fill || '',
  modsText: String(fields.modsText ?? '').replace(/\s+/g, ' ').trim(),
  description: String(fields.description ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n')
    .replace(/^\n+|\n+$/g, ''),
});

/** Why the form can't be saved, or ''. */
export function skillProblem(fields) {
  const f = tidy(fields);
  if (!f.name) return 'Give the skill a name.';
  if (f.name.length > SKILL_LIMITS.name) return `A name has at most ${SKILL_LIMITS.name} characters.`;
  if (f.name.includes(':')) return 'A name can’t contain “:”.';
  if (!Number.isInteger(f.max) || f.max < 1 || f.max > SKILL_LIMITS.max) return `Ranks go from 1 to ${SKILL_LIMITS.max}.`;
  if (f.fill && !NODE_FILLS.includes(f.fill)) return 'Unknown colour.';
  if (f.modsText.length > SKILL_LIMITS.modsText) return `Modifiers have at most ${SKILL_LIMITS.modsText} characters.`;
  if (parseModifiers(f.modsText).mods.length > SKILL_LIMITS.mods) return `A skill can modify at most ${SKILL_LIMITS.mods} stats.`;
  if (f.description.length > SKILL_LIMITS.description) return `A description has at most ${SKILL_LIMITS.description} characters.`;
  if (/^\s*(?:`{3,}|~{3,})/m.test(f.description)) return 'A description can’t hold a code block.';
  return '';
}

// The one skill a block reads as.
const readBlock = (block) => [...parseBuildNote(`# Skills\n${block.join('\n')}`).skills.values()];

// The entry's first line, keeping how the name was written when it still reads right.
function skillLine(f, was) {
  const colour = f.fill ? capital(f.fill) : '';
  const extra = !f.fill && was ? was.line.other : [];
  const write = (name, withMax) => {
    const tag = [withMax ? `max ${f.max}` : '', colour, ...extra].filter(Boolean).join(', ');
    return `${was?.line.marker ?? '- '}${name}${tag ? ` (${tag})` : ''}${f.modsText ? `: ${f.modsText}` : ''}`;
  };
  const leading = was ? LEADING.exec(was.line.name)?.[0] ?? '' : '';
  const names = [was && f.name === was.name ? was.line.name : `${leading}${f.name}`, f.name];
  const needsMax = f.max > 1 || Boolean(was?.line.hasMax) || extra.length > 0;
  for (const withMax of needsMax ? [true] : [false, true]) {
    for (const name of names) {
      const line = write(name, withMax);
      const read = readBlock([line]);
      if (read.length === 1 && read[0].name === f.name && read[0].max === f.max && (read[0].fill ?? '') === f.fill) return line;
    }
  }
  return null;
}

// The description's lines as they go into the note. Four spaces for one that
// would otherwise be read as a heading.
const noteLines = (description, indent) => (description
  ? description.split('\n').map((l) => (!l ? '' : `${/^ {0,3}#{1,6}\s/.test(l) ? '    ' : indent}${l}`)) : []);

const REFUSED = 'This note’s layout doesn’t allow that change to be made safely. Edit it in the Notes tab.';
const UNWRITABLE = 'That name or text can’t be written in a note so that it reads back the same. Leave out markdown symbols.';

const others = (catalog, keys) => JSON.stringify([
  [...catalog.attributes],
  [...catalog.types.values()].map((t) => [t.name, t.items]),
  [...catalog.skills].filter(([key]) => !keys.includes(key)).sort(([a], [b]) => (a < b ? -1 : 1)),
]);

// The new text, or a refusal when anything but the named skills reads differently.
function checked(before, lines, keys, expected) {
  const content = joinLines(lines);
  const after = parseBuildNote(content);
  if (others(before, keys) !== others(after, keys) || !expected(after.skills)) return { error: REFUSED };
  return { content };
}

const matches = (skill, f) => Boolean(skill) && skill.name === f.name && skill.max === f.max && (skill.fill ?? '') === f.fill;

const eolOf = (lines) => lines.find((l) => l.end)?.end ?? '\n';

/** Append a skill under "# Skills", adding the heading at the end if there is none. */
export function addNoteSkill(content, fields) {
  const problem = skillProblem(fields);
  if (problem) return { error: problem };
  const f = tidy(fields);
  const { catalog, entries, headings, lines } = scan(content);
  const key = nameKey(f.name);
  if (catalog.skills.has(key)) return { error: `The note already has a skill called “${catalog.skills.get(key).name}”.`, conflict: true };
  const line = skillLine(f);
  if (!line) return { error: UNWRITABLE };
  const block = [line, ...noteLines(f.description, '  ')];
  const eol = eolOf(lines);
  const text = joinLines(lines);
  const blank = (at) => at < 0 || !lines[at]?.text.trim();

  // A final newline leaves an empty last "line": not one of the note's.
  const total = lines.length - (lines.at(-1).text === '' && lines.length > 1 ? 1 : 0);
  const heading = headings.find((h) => h.heading === 'skills');
  let added = block;
  let at = total;
  if (!text) at = 0;
  if (heading) {
    const next = headings.find((h) => h.line > heading.line)?.line ?? total;
    const inside = entries.filter((e) => e.start > heading.line && e.start < next);
    let after = inside.length ? inside.at(-1).end : next - 1;
    while (after > heading.line && blank(after)) after -= 1;
    at = after + 1;
    // A blank line between the heading, or text, and the first skill.
    if (!inside.length) added = ['', ...block];
  } else {
    added = [...(!text || blank(total - 1) ? [] : ['']), '# Skills', '', ...block];
  }
  const out = lines.slice(0, total === 0 ? 0 : total).map((l) => ({ ...l }));
  if (!text) out.length = 0;
  const atEnd = at >= out.length;
  const finalEnd = !text || lines.at(-1).text === '';
  if (atEnd && out.length && !out.at(-1).end) out.at(-1).end = eol;
  out.splice(at, 0, ...added.map((t, i) => ({ text: t, end: atEnd && i === added.length - 1 && !finalEnd ? '' : eol })));
  return checked(catalog, out, [key], (skills) => matches(skills.get(key), f));
}

const CHANGED = 'This skill changed in the note since you opened it, so nothing was saved.';
const GONE = 'This skill is no longer in the note, so nothing was saved.';

function find(content, name, block) {
  const read = scan(content);
  const found = read.entries.find((e) => nameKey(e.skill.name) === nameKey(name));
  if (!found) return { error: GONE, conflict: true };
  const was = describe(found, read.lines);
  return was.block === block ? { ...read, was } : { error: CHANGED, conflict: true };
}

/** Change the skill `name`, read as `block`. Its line and description are rewritten only if they changed. */
export function updateNoteSkill(content, name, block, fields) {
  const problem = skillProblem(fields);
  if (problem) return { error: problem };
  const f = tidy(fields);
  const at = find(content, name, block);
  if (at.error) return at;
  const { catalog, lines, was } = at;
  const oldKey = nameKey(name);
  const key = nameKey(f.name);
  if (key !== oldKey && catalog.skills.has(key)) return { error: `The note already has a skill called “${catalog.skills.get(key).name}”.` };
  const before = tidy(was);
  const eol = lines[was.start].end || eolOf(lines);

  let head = lines[was.start].text;
  if (['name', 'max', 'fill', 'modsText'].some((k) => f[k] !== before[k])) {
    head = skillLine(f, was);
    if (!head) return { error: UNWRITABLE };
  }
  const tail = f.description === before.description
    ? lines.slice(was.start + 1, was.end + 1)
    : noteLines(f.description, was.indent).map((text) => ({ text, end: eol }));
  const entry = [{ text: head, end: eol }, ...tail.map((l) => ({ ...l }))];
  // The last line keeps the ending the old entry had, or none at the end of the note.
  entry.forEach((l, i) => { if (i < entry.length - 1 && !l.end) l.end = eol; });
  entry.at(-1).end = lines[was.end].end;
  const out = [...lines.slice(0, was.start), ...entry, ...lines.slice(was.end + 1)];
  const wanted = noteLines(f.description, was.indent);
  const text = readBlock([head, ...wanted])[0]?.notes ?? '';
  return checked(catalog, out, [oldKey, key], (skills) => matches(skills.get(key), f)
    && (f.description === before.description || skills.get(key).notes === text));
}

/** Delete the skill `name`, read as `block`. */
export function removeNoteSkill(content, name, block) {
  const at = find(content, name, block);
  if (at.error) return at;
  const { catalog, entries, lines, was } = at;
  const out = [...lines.slice(0, was.start), ...lines.slice(was.end + 1)];
  if (was.end === lines.length - 1 && was.start > 0 && !lines[was.end].end) {
    out[out.length - 1] = { ...out.at(-1), end: '' };
  }
  const key = nameKey(name);
  // Another entry of the same name, if the note has one, now counts.
  const again = entries.filter((e) => nameKey(e.skill.name) === key).length > 1;
  return checked(catalog, out, [key], (skills) => again || !skills.has(key));
}
