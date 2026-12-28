// What pasting a build data file, or part of one, would change in the note. Pure.
//
// Nothing is ever removed: an entry the paste leaves out stays, and so does
// whatever a pasted entry leaves out (ranks, colour, group, modifiers,
// description, image).

import { matchStat, nameKey } from './buildShared.mjs';
import { entryProblem, readCatalog } from './noteCatalog.mjs';

const BULLET = /^ ?(?:[-*+]|\d{1,9}[.)])\s+\S/;
const FENCE = /^\s*(`{3,}|~{3,})/;

const closes = (line, fence) => {
  const mark = FENCE.exec(line)?.[1];
  return mark?.[0] === fence[0] && mark.length >= fence.length && line.trim() === mark;
};

// Without the format examples of a new note (seedBuildNote): copied along with the
// note, they are not entries.
function dropExamples(lines) {
  let fence = null;
  return lines.filter((line) => {
    if (fence) {
      if (closes(line, fence)) fence = null;
      return false;
    }
    const mark = FENCE.exec(line)?.[1];
    if (mark && line.trim().slice(mark.length).trim() === 'example') fence = mark;
    return !fence;
  });
}

/** The text inside a chat answer's code blocks, or all of it when they list nothing. */
export function unfence(text) {
  const lines = dropExamples(String(text ?? '').replace(/\r\n?/g, '\n').split('\n'));
  const inside = [];
  let fence = null;
  for (const line of lines) {
    const mark = FENCE.exec(line)?.[1];
    if (!fence && mark) {
      fence = mark;
      inside.push('');
    } else if (fence && closes(line, fence)) fence = null;
    else if (fence) inside.push(line);
  }
  // Half a copied block leaves a lone fence.
  return (inside.some((l) => BULLET.test(l)) ? inside : lines.filter((l) => !FENCE.test(l))).join('\n');
}

const modsKey = (e) => JSON.stringify([
  e.mods.map((m) => [nameKey(m.stat), m.value, m.unit]), e.effects.map((t) => nameKey(t)),
]);

// The fields of a pasted entry that differ from the note's; what it leaves out isn't one.
function differences(entry, current) {
  const fields = {};
  if (entry.kind === 'attribute') {
    if (entry.base !== null && (entry.base !== current.base || entry.suffix !== current.suffix)) fields.modsText = entry.modsText;
    return fields;
  }
  if (entry.kind === 'skill') {
    if (entry.group && nameKey(entry.group) !== nameKey(current.group)) fields.group = entry.group;
    if (entry.hasMax && entry.max !== current.max) fields.max = entry.max;
    if (entry.fill && entry.fill !== current.fill) fields.fill = entry.fill;
  }
  if ((entry.mods.length || entry.effects.length) && modsKey(entry) !== modsKey(current)) fields.modsText = entry.modsText;
  if (entry.notes && entry.notes !== current.notes) {
    // A skill's description holds its pictures, which a paste need not repeat.
    const lost = entry.kind === 'skill' ? current.description.split('\n')
      .filter((l) => /^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(l) && !entry.description.includes(l.trim())) : [];
    fields.description = [entry.description, ...lost].join('\n');
  }
  if (entry.kind === 'item' && entry.icon && entry.icon !== current.icon) fields.icon = entry.icon;
  return fields;
}

const newFields = (e) => (e.kind === 'attribute' ? { name: e.name, modsText: e.modsText } : {
  name: e.name, group: e.group, max: e.max ?? 1, fill: e.fill ?? '', modsText: e.modsText,
  description: e.description, icon: e.icon ?? '',
});

const some = (names) => (names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', '));

/**
 * { rows, warnings }. A row per pasted entry, in the order attributes, items,
 * skills: { id, kind, name, group, status: 'new' | 'changed' | 'same' | 'invalid',
 * entry, current?, differs: [field], change?, problem?, ticked }. `change` is
 * for applyChanges; `ticked` is whether to apply it unless said otherwise.
 */
export function diffPaste(content, pasted) {
  const text = unfence(pasted);
  const note = readCatalog(content);
  const paste = readCatalog(text);
  const have = new Map([...note.attributes, ...note.items, ...note.skills].map((e) => [e.id, e]));
  const noteTypes = new Set(note.types.map(nameKey));
  const noteGroups = new Set(note.groups.map(nameKey));
  const warnings = [];

  // A "##" without "# Skills" above it reads as a slot type.
  const doubtful = new Set(paste.items
    .filter((i) => !noteTypes.has(nameKey(i.group)) && (noteGroups.has(nameKey(i.group)) || /\(max \d+[^()]*\)$/i.test(i.name)))
    .map((i) => nameKey(i.group)));

  const rows = [...paste.attributes, ...paste.items, ...paste.skills].map((entry) => {
    const { id, kind, name, group } = entry;
    const current = have.get(id);
    const row = { id, kind, name, group, entry, current, differs: [], ticked: false };
    if (!current) {
      const add = newFields(entry);
      const problem = entryProblem(kind, add);
      if (problem) return { ...row, status: 'invalid', problem };
      return { ...row, status: 'new', change: { kind, add }, ticked: !(kind === 'item' && doubtful.has(nameKey(group))) };
    }
    const fields = differences(entry, current);
    const differs = Object.keys(fields);
    if (!differs.length) return { ...row, status: 'same' };
    const problem = entryProblem(kind, { ...current, ...fields });
    if (problem) return { ...row, status: 'invalid', differs, problem };
    // An attribute's value may be the character's own: only on request.
    return { ...row, status: 'changed', differs, change: { ref: current, fields }, ticked: kind !== 'attribute' };
  });

  const lines = text.split('\n').filter((l) => BULLET.test(l)).length;
  const read = rows.length + paste.repeated.length;
  if (lines > read) {
    warnings.push(`${lines - read} list ${lines - read === 1 ? 'line was' : 'lines were'} not read. Put them under “# Attributes”, `
      + '“# Items” with a “## ” slot type, or “# Skills”.');
  }
  if (paste.repeated.length) warnings.push(`Listed twice, so only the first counts: ${some(paste.repeated)}.`);
  for (const key of doubtful) {
    const type = paste.types.find((t) => nameKey(t) === key);
    warnings.push(`“${type}” is read as an item slot type. If these are skills, put “# Skills” above that heading.`);
  }
  const odd = paste.skills.filter((s) => s.unknownFill).map((s) => `${s.name} (${s.unknownFill})`);
  if (odd.length) warnings.push(`Unknown colour, ignored: ${some(odd)}.`);
  const blank = paste.attributes.filter((a) => a.base === null).map((a) => a.name);
  if (blank.length) warnings.push(`No number to read for: ${some(blank)}.`);
  const stats = new Map([...note.attributes, ...paste.attributes].map((a) => [nameKey(a.name), a]));
  const unmatched = new Map([...paste.items, ...paste.skills].flatMap((e) => e.mods)
    .filter((m) => !matchStat(stats, m))
    .map((m) => (m.unit === '%' && !m.stat.endsWith('%') ? `${m.stat} %` : m.stat)).map((n) => [nameKey(n), n]));
  if (unmatched.size) warnings.push(`No attribute named ${some([...unmatched.values()])}: those modifiers won’t be counted until “# Attributes” lists them.`);

  return { rows, warnings };
}
