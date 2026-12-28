import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_EXAMPLE, noteFormatPrompt } from '../src/utils/noteFormat.mjs';
import {
  COLOR_FILLS, ELEMENT_FILLS, NOTE_LIMITS, matchStat, nameKey, parseBuildNote,
} from '../src/utils/buildShared.mjs';

const stats = (attributes) => new Map([...attributes].map(([key, a]) => [key, { name: a.name, suffix: a.suffix }]));
// What the app would warn about, or silently leave out.
function warnings(markdown) {
  const { attributes, types, skills } = parseBuildNote(markdown);
  const out = [];
  for (const a of attributes.values()) if (a.base === null) out.push(`${a.name}: no number`);
  for (const s of skills.values()) if (s.unknownFill) out.push(`${s.name}: unknown colour`);
  const items = [...types.values()].flatMap((t) => (t.items.length ? t.items : (out.push(`${t.name}: no items`), [])));
  for (const entry of [...items, ...skills.values()]) {
    for (const effect of entry.effects) out.push(`${entry.name}: not a modifier: ${effect}`);
    for (const mod of entry.mods) if (!matchStat(stats(attributes), mod)) out.push(`${entry.name}: no attribute ${mod.stat}`);
  }
  // Every bullet became an entry.
  const bullets = markdown.match(/^- /gm).length;
  if (attributes.size + items.length + skills.size !== bullets) out.push('a line was not read');
  return out;
}

test('the example reads with no warnings', () => {
  assert.deepEqual(warnings(NOTE_EXAMPLE), []);
  const { attributes, types, skills } = parseBuildNote(NOTE_EXAMPLE);
  assert.deepEqual([...attributes.values()].map((a) => [a.name, a.base, a.suffix]),
    [['Might', 10, ''], ['Focus', 12, ''], ['Crit %', 5, '%']]);
  assert.deepEqual([...types.values()].map((t) => [t.name, t.items.map((i) => i.name)]),
    [['Weapon', ['Ember Blade', 'Oak Staff']], ['Ring', ['Quiet Band']]]);
  assert.equal(types.get('weapon').items[0].notes, 'Found in the old forge.');
  assert.deepEqual([...skills.values()].map((s) => [s.name, s.group, s.max, s.fill, s.notes]), [
    ['Second Wind', undefined, 1, 'wind', ''],
    ['Cinder Strike', 'Flame', 5, 'fire', 'A blow that leaves a burning mark.'],
    ['Calm Mind', 'Mind', 3, undefined, ''],
  ]);
});

test('the copied text holds the instructions, every colour and limit, and the example', () => {
  const text = noteFormatPrompt();
  assert.match(text, /which game and which class/);
  assert.match(text, /in one code block/);
  assert.match(text, /only some entries/);
  for (const fill of [...COLOR_FILLS, ...ELEMENT_FILLS]) assert.match(text, new RegExp(`^- ${fill}: \\S`, 'm'), fill);
  const { attributeValue, value, ...quoted } = NOTE_LIMITS;
  for (const [key, limit] of Object.entries(quoted)) assert.match(text, new RegExp(`\\b${limit}\\b`), key);
  assert.ok(text.includes(value.toLocaleString('en-US')));
  assert.ok(text.includes(`\`\`\`markdown\n${NOTE_EXAMPLE}\`\`\``));
  // Pasted into a note by mistake, its fenced example is skipped.
  assert.equal(parseBuildNote(text).skills.has('cinder strike'), false);
});

test('the parser cuts where the text says', () => {
  const long = (n) => 'x'.repeat(n + 5);
  const L = NOTE_LIMITS;
  const { attributes, types, skills } = parseBuildNote([
    '# Attributes', `- ${long(L.statName)}: 1`, `- A: 1 ${'u'.repeat(L.suffix)}`, `- B: 1 ${'u'.repeat(L.suffix + 1)}`,
    '# Items', `## ${long(L.slotType)}`, `- ${long(L.itemName)}: A +1 ${'u'.repeat(L.unit)}, A +1 ${'u'.repeat(L.unit + 1)}`,
    '# Skills', `- ${long(L.skillName)} (max ${L.maxRank + 1}): A +${L.value * 10}, ${long(L.modifierName)} +1`,
  ].join('\n'));
  const [type] = types.values();
  const [skill] = skills.values();
  assert.deepEqual([[...attributes.values()][0].name.length, type.name.length, type.items[0].name.length, skill.name.length],
    [L.statName, L.slotType, L.itemName, L.skillName]);
  assert.deepEqual([attributes.get('a').base, attributes.get('b').base], [1, null]);
  assert.equal(type.items[0].mods.length, 1);
  assert.deepEqual([skill.max, skill.mods.length], [L.maxRank, 0]);
});

// The rules the text states that are easy to get wrong.
test('the stated rules are how the parser behaves', () => {
  const read = (lines) => parseBuildNote(lines.join('\n'));
  assert.ok(read(['# My build', '# Skills', '- A']).types.has('my build'), 'another "#" heading is a slot type');
  assert.equal(read(['# Items', '- Loose']).types.size, 0, 'an item above the first "## " is ignored');
  assert.equal(read(['# Skills', '- Guard (Passive)']).skills.has('guard (passive)'), true);
  const grouped = read(['# Skills', '- A', '## One', '- B', '## Two', '- b']);
  assert.deepEqual([...grouped.skills.values()].map((s) => [s.name, s.group]), [['A', undefined], ['B', 'One']]);
  assert.equal(read(['# Skills', '- A: x', '  note', 'end', '  not']).skills.get('a').notes, 'note');
  const { attributes } = read(['# Attributes', '- Crit %: 5%', '- Might: 1']);
  const counts = (stat, unit) => Boolean(matchStat(stats(attributes), { stat, unit, value: 1 }));
  assert.deepEqual([counts('Crit %', ''), counts('crit', '%'), counts('Might', ''), counts('Might', '%')], [true, true, true, false]);
  assert.equal(nameKey('  MIGHT '), 'might');
});
