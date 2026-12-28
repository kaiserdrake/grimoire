import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LIMITS, ORB, linkKindOf, orbEnds, addLink, addNoteSkills, addNoteStats, addRank, addSection, addSlot, addStat, clip, computeStats, emptyBuildData,
  equipItem, formatSigned, freeNodeSpot, linkEnds, linkToNote, matchStat, moveSection, moveSlot, nextId,
  normalizeData, parseBuildNote, parseModifiers, parseValue, removeLink, removeNode, removeSection, removeStat,
  COLOR_FILLS, ELEMENT_FILLS, NODE_FILLS, renameNode, resolveNode, resolveSlot, resolveStat, saveNode, seedBuildNote, setColumns, setNodeFill,
  setNote, setSlotType, slotTypes, spentPoints, unmetRequirements, updateLink, updateSection, updateStat,
  addSkillSlot, noteListsAs, setSlot, setSlotSkill, skillChoices, NO_FILL, nodeFill,
  firstFreeCell, setRows, slotKind, itemUses, renameItemPicks, dragSpot, placeNode, setStatColumns,
} from '../src/utils/buildCalc.mjs';
import { PIN_COLORS } from '../src/utils/mapCategories.mjs';

const mod = (stat, value, unit = '') => ({ stat, value, unit });

const NOTE = `---
tags: [x]
---
# Attributes
- Int: 45
- **Crit %**: 12%
- Life: 1,200
- Speed
- Int: 1

# Items
Intro text, not an item.

## Ring
- Sapphire Band: Int +5, Crit % +2
  Drops in the vault.
    - nested bullet stays in the notes
  ![band](/uploads/games/1/icons/band.png)
- [ ] **Plain Loop**
- Odd Ring: +3 Int; grants levitation

### Act 2
* Heavy Ring: Armor +1,200, Cold damage +10%, Int −2

\`\`\`
## Fake
- Fake: Int +1
\`\`\`

## head
1. Crown: Int 8
## Head
- Crown: Int +99
- Hood

# Skills
- Focus (max 3): Int +2
  Sharpens the mind.
### Frost
- Frost Nova: Cold damage +5%, freezes
- Focus (max 9): Int +50
`;
const catalog = () => parseBuildNote(NOTE);
const loaded = () => ({ status: 'ok', catalog: catalog() });
const names = (map) => [...map.values()].map((x) => x.name);

test('build data notes: attributes, slot types with items, and skills', () => {
  const { attributes, types, skills } = catalog();
  assert.deepEqual([...attributes.values()].map((a) => [a.name, a.base, a.suffix]),
    [['Int', 45, ''], ['Crit %', 12, '%'], ['Life', 1200, ''], ['Speed', null, '']]);
  assert.deepEqual(names(types), ['Ring', 'head']);
  assert.deepEqual(types.get('ring').items.map((i) => i.name), ['Sapphire Band', 'Plain Loop', 'Odd Ring', 'Heavy Ring']);
  assert.deepEqual(types.get('head').items.map((i) => i.name), ['Crown', 'Hood']);
  const [band, loop, odd, heavy] = types.get('ring').items;
  assert.deepEqual(band.mods, [mod('Int', 5), mod('Crit %', 2)]);
  assert.equal(band.notes, 'Drops in the vault.\n- nested bullet stays in the notes');
  assert.equal(band.icon, '/uploads/games/1/icons/band.png');
  assert.deepEqual(loop.mods, []);
  assert.deepEqual([odd.mods, odd.effects], [[mod('Int', 3)], ['grants levitation']]);
  assert.deepEqual(heavy.mods, [mod('Armor', 1200), mod('Cold damage', 10, '%'), mod('Int', -2)]);
  assert.deepEqual(types.get('head').items[0].mods, [mod('Int', 8)], 'the first of a name wins');
  assert.deepEqual(skills.get('focus'), { name: 'Focus', max: 3, mods: [mod('Int', 2)], effects: [], notes: 'Sharpens the mind.' });
  assert.deepEqual([skills.get('frost nova').max, skills.get('frost nova').effects], [1, ['freezes']]);
});

test('a note with only type headings is a list of items', () => {
  for (const note of ['## Ring\n- A\n', '# Ring\n- A\n', '# Items\n\n## Ring\n- A\n', '# Skills\n# Ring\n- A\n']) {
    const { types, skills, attributes } = parseBuildNote(note);
    assert.deepEqual(types.get('ring').items.map((i) => i.name), ['A'], note);
    assert.equal(skills.size + attributes.size, 0);
  }
});

test('notes: empty, windows line endings and unsafe images', () => {
  for (const note of ['', null, '- loose item']) assert.equal(parseBuildNote(note).types.size, 0);
  const [item] = parseBuildNote('## Ring\r\n- A ![x](javascript:alert(1)): Int +1\r\n').types.get('ring').items;
  assert.deepEqual([item.name, item.icon], ['A', '']);
});

test('modifiers', () => {
  assert.deepEqual(parseModifiers('Int +5, +10% Cold damage, Str -3').mods,
    [mod('Int', 5), mod('Cold damage', 10, '%'), mod('Str', -3)]);
  assert.deepEqual(parseModifiers('Armor +1,200,Int +1').mods, [mod('Armor', 1200), mod('Int', 1)]);
  assert.deepEqual(parseModifiers('Fire resist 1.5, teleports, 12').rest, ['teleports', '12']);
  assert.deepEqual(parseModifiers(''), { mods: [], rest: [] });
});

test('a percent modifier only counts towards a percent stat', () => {
  const stats = new Map([['damage', { suffix: '' }], ['crit', { suffix: '%' }], ['speed %', { suffix: '' }]]);
  assert.equal(matchStat(stats, mod('Damage', 5, '%')), undefined);
  assert.ok(matchStat(stats, mod('crit', 5, '%')));
  assert.ok(matchStat(stats, mod('crit', 5)));
  assert.ok(matchStat(stats, mod('Speed', 5, '%')));
});

// Manual build: two attribute sections that share "Int", a ring grid and a tree.
const sample = () => {
  let d = emptyBuildData();
  d = addSection(d, 'attributes');
  d = addSection(d, 'attributes');
  d = addSection(d, 'equipment');
  d = addSection(d, 'skills');
  d = setNote(d, 9);
  d = addStat(d, 'sec1', { name: 'Int', base: 45 });
  d = addStat(d, 'sec1', { name: 'Crit %', base: 12, suffix: '%' });
  d = addStat(d, 'sec2', { name: 'int', base: 5 });
  d = addSlot(d, 'sec3', { type: 'Ring' });
  d = addSlot(d, 'sec3', { type: 'ring', col: 2, row: 1 });
  d = equipItem(d, 'sec3', 'sl1', 'sapphire band');
  d = saveNode(d, 'sec4', { name: 'Focus', max: 3, mods: [mod('Int', 2)] });
  d = saveNode(d, 'sec4', { name: 'Nova', max: 1, mods: [] }, 'n1');
  return d;
};
const section = (d, type) => d.sections.find((s) => s.type === type);
const equipment = (d) => section(d, 'equipment');
const tree = (d) => section(d, 'skills');
const total = (d, name, note = loaded()) => computeStats(d, note).stats.get(name).total;

test('totals combine every section and list the sources', () => {
  let d = addRank(sample(), 'sec4', 'n1', 2);
  const { stats, missing } = computeStats(d, loaded());
  const int = stats.get('int');
  assert.deepEqual([int.base, int.total, int.bonus], [50, 59, 9]);
  assert.deepEqual(int.sources.map((s) => [s.kind, s.label, s.value]),
    [['base', 'Base', 45], ['base', 'Base', 5], ['item', 'Sapphire Band', 5], ['skill', 'Focus ×2', 4]]);
  assert.equal(stats.get('crit %').total, 14);
  assert.equal(missing, 0);
  d = removeSection(d, 'sec3');
  assert.equal(total(d, 'int'), 54);
});

test('base values come from the note; a value set on the build overrides it', () => {
  let d = setNote(addSection(emptyBuildData(), 'attributes'), 9);
  d = addNoteStats(d, 'sec1', ['Int', 'Life', 'int']);
  assert.deepEqual(section(d, 'attributes').stats.map((s) => [s.name, s.base]), [['Int', null], ['Life', null]]);
  assert.equal(total(d, 'int'), 45);
  const stat = () => section(d, 'attributes').stats[0];
  assert.equal(resolveStat(9, stat(), loaded()).status, 'note');
  d = updateStat(d, 'sec1', 's1', { base: 60 });
  assert.equal(total(d, 'int'), 60);
  assert.deepEqual([resolveStat(9, stat(), loaded()).status, resolveStat(9, stat(), loaded()).noteBase], ['override', 45]);
  d = updateStat(d, 'sec1', 's1', { base: null });
  const edited = { status: 'ok', catalog: parseBuildNote(NOTE.replace('Int: 45', 'Int: 50')) };
  assert.equal(total(d, 'int', edited), 50, 'note edits reach the build');
  // A second section naming the same attribute doesn't count the note twice.
  d = addStat(addSection(d, 'attributes'), 'sec2', { name: 'INT', base: null });
  assert.equal(total(d, 'int'), 45);
  d = updateStat(d, 'sec2', 's1', { base: 7 });
  assert.equal(total(d, 'int'), 7, 'and a set value replaces it');
});

test('missing or renamed entries are kept and reported, not counted', () => {
  let d = setNote(addSection(emptyBuildData(), 'attributes'), 9);
  d = addStat(addStat(d, 'sec1', { name: 'Wisdom', base: null }), 'sec1', { name: 'Speed', base: null });
  d = addNoteSkills(addSection(d, 'skills'), 'sec2', ['Focus', 'Gone']);
  d = addRank(d, 'sec2', 'n2', 1, 3);
  const [wisdom, speed] = section(d, 'attributes').stats;
  assert.equal(resolveStat(9, wisdom, loaded()).status, 'entry-missing');
  assert.equal(resolveStat(9, speed, loaded()).status, 'no-number');
  assert.equal(resolveStat(9, speed, { status: 'missing' }).status, 'note-missing');
  assert.equal(resolveStat(null, speed, undefined).status, 'no-note');
  assert.equal(resolveStat(9, speed, undefined).status, 'loading');
  assert.equal(resolveNode(9, tree(d).nodes[1], loaded()).status, 'entry-missing');
  assert.deepEqual([tree(d).nodes[1].name, tree(d).nodes[1].rank], ['Gone', 1]);
  assert.equal(computeStats(d, loaded()).missing, 3);
  assert.equal(computeStats(d, { status: 'missing' }).missing, 4);
  assert.equal(computeStats(d, undefined).loading, true);
  d = renameNode(d, 'sec2', 'n2', 'Frost Nova');
  assert.equal(resolveNode(9, tree(d).nodes[1], loaded()).status, 'note');
});

test('missing items, types and notes', () => {
  const d = sample();
  const status = (data, note = loaded(), slot = 0) => resolveSlot(data.noteId, equipment(data).slots[slot], note).status;
  assert.equal(status(d), 'ok');
  assert.equal(status(d, loaded(), 1), 'empty');
  assert.equal(status(d, null), 'loading');
  assert.equal(status(d, { status: 'missing' }), 'note-missing');
  assert.equal(status(setNote(d, null), null), 'no-note');
  assert.equal(status(setSlotType(d, 'sec3', 'sl1', 'Amulet')), 'type-missing');
  const gone = equipItem(d, 'sec3', 'sl1', 'Renamed Band');
  assert.equal(status(gone), 'entry-missing');
  assert.equal(equipment(gone).slots[0].item, 'Renamed Band');
  assert.equal(computeStats(gone, loaded()).missing, 1);
  assert.equal(total(gone, 'int'), 50);
});

test('slots: cells, moving, swapping and narrowing the grid', () => {
  let d = sample();
  const cells = (data) => equipment(data).slots.map((s) => [s.id, s.col, s.row]);
  assert.deepEqual(cells(d), [['sl1', 0, 0], ['sl2', 2, 1]]);
  d = addSlot(d, 'sec3', { type: 'Head', col: 0, row: 0 });
  assert.deepEqual(cells(d)[2], ['sl3', 1, 0], 'a taken cell gives the first free one');
  d = moveSlot(d, 'sec3', 'sl1', 2, 1);
  assert.deepEqual(cells(d).slice(0, 2), [['sl1', 2, 1], ['sl2', 0, 0]]);
  assert.equal(moveSlot(d, 'sec3', 'sl1', 6, 0), d, 'outside the grid');
  d = setColumns(d, 'sec3', 2);
  assert.equal(equipment(d).columns, 2);
  assert.ok(equipment(d).slots.every((s) => s.col < 2));
  assert.equal(new Set(equipment(d).slots.map((s) => `${s.col},${s.row}`)).size, 3);
  assert.deepEqual(slotTypes(equipment(d)), ['ring', 'Head']);
});

test('a note made from a build reads back and takes over its definitions', () => {
  const d = sample();
  const text = seedBuildNote(d);
  const made = parseBuildNote(text);
  assert.deepEqual(names(made.attributes), ['Int', 'Crit %']);
  assert.deepEqual(names(made.types), ['Ring']);
  assert.ok([...made.types.values()].every((t) => t.items.length === 0));
  assert.deepEqual(names(made.skills), ['Focus', 'Nova']);
  const linked = linkToNote(d, made);
  const bases = linked.sections.slice(0, 2).flatMap((s) => s.stats.map((x) => x.base));
  assert.deepEqual(bases, [45, null, 5], 'two stats called Int keep their own values');
  assert.deepEqual(tree(linked).nodes.map((n) => [n.max, n.mods]), [[null, null], [null, null]]);
  const note = { status: 'ok', catalog: made };
  assert.equal(total(linked, 'int', note), total(d, 'int', note));
  assert.equal(computeStats(linked, note).missing, computeStats(d, note).missing);
  const empty = parseBuildNote(seedBuildNote(emptyBuildData()));
  assert.equal(empty.attributes.size + empty.types.size + empty.skills.size, 0);
});

test('skills: ranks are clamped, prerequisites and cap only warn', () => {
  let d = sample();
  d = addRank(d, 'sec4', 'n2', 5);
  assert.equal(tree(d).nodes[1].rank, 1);
  assert.equal(addRank(d, 'sec4', 'n2', 1), d);
  assert.deepEqual(unmetRequirements(tree(d), tree(d).nodes[1]).map((n) => n.name), ['Focus']);
  d = updateSection(addRank(d, 'sec4', 'n1', 3), 'sec4', { pointCap: 1 });
  assert.equal(spentPoints(tree(d)), 4);
  assert.deepEqual(unmetRequirements(tree(d), tree(d).nodes[1]), []);
  d = saveNode(d, 'sec4', { ...tree(d).nodes[0], max: 2 });
  assert.equal(tree(d).nodes[0].rank, 2);
  // A note that lowered the maximum: the rank stays and can only go down.
  assert.equal(addRank(d, 'sec4', 'n1', 1, 1), d);
  assert.equal(tree(addRank(d, 'sec4', 'n1', -1, 1)).nodes[0].rank, 1);
});

test('links: kinds, direction, one per pair, and gone with their nodes', () => {
  let d = sample();
  const links = () => tree(d).links.map((l) => [l.from, l.to, l.kind]);
  assert.deepEqual(links(), [['n1', 'n2', 'arrow']]);
  assert.equal(addLink(d, 'sec4', 'n2', 'n1'), d, 'one link per pair');
  assert.equal(addLink(d, 'sec4', 'n1', 'n1'), d);
  assert.equal(addLink(d, 'sec4', 'n1', 'n9'), d);
  d = updateLink(d, 'sec4', 'l1', { from: 'n2', to: 'n1' });
  assert.deepEqual(links(), [['n2', 'n1', 'arrow']]);
  d = addRank(d, 'sec4', 'n1', 1);
  assert.equal(unmetRequirements(tree(d), tree(d).nodes[0]).length, 1);
  d = updateLink(d, 'sec4', 'l1', { kind: 'line' });
  assert.equal(unmetRequirements(tree(d), tree(d).nodes[0]).length, 0, 'a line never warns');
  assert.deepEqual(tree(removeLink(d, 'sec4', 'l1')).links, []);
  d = removeNode(d, 'sec4', 'n2');
  assert.deepEqual([tree(d).nodes.map((n) => n.id), tree(d).links], [['n1'], []]);
});

test('skills: new nodes never overlap and links stop at the borders', () => {
  const nodes = tree(sample()).nodes;
  assert.deepEqual([nodes[1].x, nodes[1].y], [200, 20]);
  const spot = freeNodeSpot(nodes, nodes[0]);
  assert.ok(spot.x === 200 && spot.y >= 20 + 76);
  const near = freeNodeSpot([{ x: 420, y: 20 }]);
  assert.ok(freeNodeSpot([{ x: 20, y: 20 }, { x: 420, y: 20 }]).x === 200 && near.x === 20);
  assert.notDeepEqual(freeNodeSpot([{ x: 20, y: 20 }, { x: 200, y: 20 }, { x: 420, y: 20 }]), { x: 560, y: 20 }, 'no touching');
  const many = tree(addNoteSkills(addSection(emptyBuildData(), 'skills'), 'sec1',
    Array.from({ length: 200 }, (_, i) => `S${i}`))).nodes;
  assert.equal(new Set(many.map((n) => `${n.x},${n.y}`)).size, 200);
  assert.ok(many.every((n) => n.x <= 4000 && n.y <= 4000));
  assert.deepEqual(linkEnds({ x: 0, y: 0 }, { x: 200, y: 0 }), { x1: 140, y1: 38, x2: 200, y2: 38 });
  assert.deepEqual(linkEnds({ x: 0, y: 0 }, { x: 0, y: 100 }), { x1: 70, y1: 76, x2: 70, y2: 100 });
});

test('sections keep their order, titles and ids', () => {
  let d = sample();
  assert.deepEqual(d.sections.map((s) => s.title), ['Attributes', 'Attributes 2', 'Equipment', 'Skill tree']);
  assert.equal(moveSection(d, 'sec1', -1), d);
  d = moveSection(d, 'sec3', -1);
  assert.deepEqual(d.sections.map((s) => s.id), ['sec1', 'sec3', 'sec2', 'sec4']);
});

test('renaming a stat carries skill modifiers when it is unambiguous', () => {
  const modsOf = (d) => tree(d).nodes[0].mods[0].stat;
  const d = sample();
  assert.equal(modsOf(updateStat(d, 'sec1', 's1', { name: 'Wits' })), 'Int', 'another "int" keeps the name');
  const alone = removeStat(d, 'sec2', 's1');
  assert.equal(modsOf(updateStat(alone, 'sec1', 's1', { name: 'Wits' })), 'Wits');
  assert.equal(modsOf(updateStat(alone, 'sec1', 's1', { name: 'Crit %' })), 'Int', 'would merge');
  const fromNote = addNoteSkills(alone, 'sec4', ['Frost Nova']);
  assert.doesNotThrow(() => updateStat(fromNote, 'sec1', 's1', { name: 'Wits' }));
});

test('old, partial and junk data never crash', () => {
  for (const raw of [undefined, null, 7, 'x', [], {}, { sections: 'x' }, { noteId: 'x', sections: [null, { type: 'nope' }] }]) {
    assert.deepEqual(normalizeData(raw), emptyBuildData());
  }
  const v1 = normalizeData({
    version: 1,
    stats: [{ id: 's1', name: 'Int', base: 45, suffix: '' }],
    slots: [{ id: 'sl1', name: 'Head' }],
    items: { i1: { id: 'i1', slotId: 'sl1', name: 'Frost Crown', mods: [] } },
    equipped: { sl1: 'i1' },
  });
  assert.deepEqual(v1.sections[1].slots, [{ id: 'sl1', type: 'Head', col: 0, row: 0, item: 'Frost Crown' }]);
  assert.equal(computeStats(v1).missing, 1);
  // Version 2: a note per equipment section, prerequisites on the nodes.
  const v2 = normalizeData({ version: 2, sections: [
    { id: 'e', type: 'equipment', noteId: 9, slots: [] },
    { id: 'k', type: 'skills', nodes: [{ id: 'a', max: 1, mods: [] }, { id: 'b', max: 1, mods: [], requires: ['a', 'b', 'gone'] }] },
  ] });
  assert.equal(v2.noteId, 9);
  assert.equal('noteId' in v2.sections[0], false);
  assert.deepEqual(v2.sections[1].links, [{ id: 'l1', from: 'a', to: 'b', kind: 'arrow' }]);
  assert.equal('requires' in v2.sections[1].nodes[1], false);
  assert.deepEqual(normalizeData(v2), v2);
  const bare = normalizeData({ sections: [{ id: 'a', type: 'skills' }, { id: 'b', type: 'equipment' }] });
  assert.equal(bare.sections[1].columns, 6);
  assert.doesNotThrow(() => computeStats(bare));
});

test('old rows are brought within the limits, so they can be saved', () => {
  const old = normalizeData({
    version: 1,
    stats: [{ id: 's1', name: '' }, { id: 's2', name: 'x'.repeat(200), base: 'lots', suffix: 'y'.repeat(20) }],
    slots: [{ id: 'sl1', name: '  ' }, { id: 'sl2', name: `${'a'.repeat(39)}😀` }, ...Array.from({ length: 200 }, (_, i) => ({ id: `z${i}` }))],
    items: { i1: { name: 'n'.repeat(500) } },
    equipped: { sl1: 'i1' },
  });
  const [attributes, gear] = old.sections;
  assert.deepEqual(attributes.stats.map((s) => [s.name.length, s.base, s.suffix.length]), [[4, 0, 0], [60, 0, 8]]);
  assert.equal(gear.slots.length, 100);
  assert.deepEqual([gear.slots[0].type, gear.slots[0].item.length], ['Slot', 120]);
  assert.equal(gear.slots[1].type, 'a'.repeat(39), 'the emoji is not cut in half');
  assert.ok([...computeStats(old).stats.values()].every((s) => Number.isFinite(s.total)));
});

test('long names are cut between characters, and still match', () => {
  assert.equal(clip('ab😀', 3), 'ab');
  assert.equal(clip('ab😀', 4), 'ab😀');
  const type = `${'t'.repeat(39)}😀 and more`;
  const name = `${'n'.repeat(119)}😀`;
  const made = parseBuildNote(`## ${type}\n- ${name}: Int +1`);
  const [entry] = made.types.values();
  assert.equal(entry.name, 't'.repeat(39));
  assert.equal(entry.items[0].name, 'n'.repeat(119));
  const slot = { type: entry.name, item: entry.items[0].name };
  assert.equal(resolveSlot(1, slot, { status: 'ok', catalog: made }).status, 'ok');
});

test('typed values and ids', () => {
  assert.equal(parseValue('1.5'), 1.5);
  for (const t of ['', ' ', '-', 'x', '1e999', '2000000000']) assert.equal(parseValue(t), null, t);
  assert.equal(formatSigned(0.1 + 0.2), '+0.3');
  assert.equal(nextId(['sl2', 's9'], 's'), 's10');
});

test('skill node fill: the pin colours or none, kept through edits', () => {
  assert.deepEqual(COLOR_FILLS, PIN_COLORS);
  assert.deepEqual(NODE_FILLS, [...PIN_COLORS, 'fire', 'water', 'ice', 'lightning', 'earth', 'wind', 'nature', 'poison', 'light', 'dark']);
  assert.equal(ELEMENT_FILLS.length, 10);
  let d = sample();
  assert.equal('fill' in tree(d).nodes[0], false, 'no fill by default');
  d = setNodeFill(d, 'sec4', 'n1', 'green');
  assert.equal(tree(d).nodes[0].fill, 'green');
  assert.equal(setNodeFill(d, 'sec4', 'n1', 'url(x)'), d);
  assert.equal(setNodeFill(d, 'sec4', 'n1', 'green'), d);
  d = saveNode(d, 'sec4', { ...tree(d).nodes[0], name: 'Renamed' });
  assert.equal(tree(normalizeData(d)).nodes[0].fill, 'green');
  assert.equal('fill' in tree(setNodeFill(d, 'sec4', 'n1', '')).nodes[0], false);
  const junk = normalizeData({ sections: [{ id: 'k', type: 'skills', nodes: [{ id: 'a', fill: 'red;}' }] }] });
  assert.equal('fill' in junk.sections[0].nodes[0], false);
});

test('old rows: a note chosen for another section is remembered, not lost', () => {
  const gear = (id, noteId) => ({ id, type: 'equipment', noteId, slots: [{ id: 'sl1', type: 'Ring', col: 0, row: 0, item: 'A' }] });
  const d = normalizeData({ version: 2, sections: [gear('a', 9), gear('b', 11), gear('c', 9), gear('d', null)] });
  assert.equal(d.noteId, 9);
  assert.deepEqual(d.sections.map((s) => s.oldNoteId), [undefined, 11, undefined, undefined]);
  assert.ok(d.sections.every((s) => !('noteId' in s) && s.slots[0].item === 'A'));
  assert.deepEqual(normalizeData(d), d, 'and survives saving and loading');
  assert.equal(setColumns(d, 'b', 2).sections[1].oldNoteId, 11);
});

test('old rows: converted prerequisites stay within the link limit', () => {
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, name: `S${i}`, max: 1, mods: [], requires: ['n0', 'n1', 'n2', 'n3'] }));
  const [section] = normalizeData({ version: 2, sections: [{ id: 'k', type: 'skills', nodes }] }).sections;
  assert.equal(section.links.length, LIMITS.links);
});

test('every element fill has its own colour', () => {
  const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');
  const colours = ELEMENT_FILLS.map((name) => css.match(new RegExp(`--build-fill-${name}: (#[0-9A-F]{6});`))?.[1]);
  assert.ok(colours.every(Boolean), String(colours));
  assert.equal(new Set(colours).size, colours.length);
});

test('tree style and the kind of new links', () => {
  let d = sample();
  const made = (data) => tree(data).links.at(-1).kind;
  assert.equal(linkKindOf(tree(d)), 'arrow');
  d = updateSection(d, 'sec4', { style: 'spheres' });
  assert.equal(linkKindOf(tree(d)), 'line');
  d = saveNode(d, 'sec4', { name: 'Child', max: 1, mods: [] }, 'n2');
  assert.equal(made(d), 'line');
  d = saveNode(d, 'sec4', { name: 'Loose', max: 1, mods: [] });
  assert.equal(made(addLink(d, 'sec4', 'n1', 'n4')), 'line');
  assert.equal(made(addLink(d, 'sec4', 'n1', 'n4', 'arrow')), 'arrow');
  d = updateSection(d, 'sec4', { linkKind: 'arrow' });
  assert.equal(made(addLink(d, 'sec4', 'n1', 'n4')), 'arrow', 'a chosen kind wins over the style');
  const kept = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual([tree(kept).style, tree(kept).linkKind], ['spheres', 'arrow']);
  const cards = normalizeData(JSON.parse(JSON.stringify(updateSection(d, 'sec4', { style: undefined }))));
  assert.equal('style' in tree(cards), false);
  assert.deepEqual([tree(cards).nodes, tree(cards).links], [tree(kept).nodes, tree(kept).links], 'switching keeps the tree');
});

test('sphere links join the centres; an arrow stops at the sphere', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 200, y: 0 };
  assert.deepEqual(orbEnds(a, b, false), { x1: 70, y1: 22, x2: 270, y2: 22 });
  assert.deepEqual(orbEnds(a, b, true), { x1: 70, y1: 22, x2: 270 - (ORB.size / 2 + 6), y2: 22 });
  assert.deepEqual(orbEnds(a, a, true), { x1: 70, y1: 22, x2: 70, y2: 22 });
});

// ── Skill slots ──────────────────────────────────────────────────────────────
const slotNote = () => ({ status: 'ok', catalog: parseBuildNote('# Attributes\n- Int: 10\n# Skills\n- Frost (max 5): Int +2\n  Cold.\n- Spark: Int +100\n') });
const slotBuild = () => ({
  version: 3,
  noteId: 9,
  sections: [
    { id: 'a', type: 'attributes', title: '', width: 'full', stats: [{ id: 's1', name: 'Int', base: null, suffix: '' }] },
    { id: 'k', type: 'skills', title: 'Tree', width: 'full', pointCap: 0,
      nodes: [{ id: 'n1', name: 'Nova', x: 20, y: 20, rank: 3, max: 4, mods: [mod('Int', 1)], fill: 'ice' }, { id: 'n2', name: 'Frost', x: 200, y: 20, rank: 0, max: null, mods: null }],
      links: [{ id: 'l1', from: 'n1', to: 'n2', kind: 'arrow' }] },
  ],
});
const nodeOf = (d, id) => d.sections[1].nodes.find((n) => n.id === id);
const intOf = (d, note = slotNote()) => computeStats(d, note).stats.get('int').total;

test('a new slot is empty, counts nothing and cannot gain ranks', () => {
  const d = addSkillSlot(slotBuild(), 'k');
  const slot = d.sections[1].nodes.at(-1);
  assert.deepEqual([slot.slot, slot.name, slot.max, slot.mods, slot.rank], [true, '', null, null, 0]);
  assert.equal(resolveNode(9, slot, slotNote()).status, 'empty');
  assert.equal(addRank(d, 'k', slot.id, 1, null), d);
  assert.equal(computeStats(d, slotNote()).missing, 0);
  assert.equal(intOf(d), 13);
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d))), d);
});

test('only the data note\u2019s skills can be picked', () => {
  assert.deepEqual(skillChoices(slotNote()).map((s) => s.name), ['Frost', 'Spark']);
  assert.deepEqual([skillChoices(undefined), skillChoices({ status: 'loading' })], [[], []]);
  // A skill defined on the build doesn't stand in for one the note lacks.
  const d = setSlotSkill(addSkillSlot(slotBuild(), 'k'), 'k', 'n3', 'Nova');
  assert.equal(resolveNode(9, nodeOf(d, 'n3'), slotNote()).status, 'entry-missing');
  assert.equal(computeStats(d, slotNote()).missing, 1);
  assert.equal(intOf(d), 13, 'only the fixed Nova counts');
});

test('a skill becomes a slot holding the note\u2019s skill of that name, or nothing', () => {
  const start = slotBuild();
  const [nova, frost] = start.sections[1].nodes;
  assert.equal(noteListsAs(slotNote().catalog, nova), false);
  assert.equal(noteListsAs(undefined, nova), false);
  assert.equal(noteListsAs(slotNote().catalog, frost), false, 'no definition of its own to lose');
  assert.equal(noteListsAs(parseBuildNote('# Skills\n- nova (max 4): Int +1'), nova), true);
  // Not listed: the definition, the name and the ranks go; links and fill stay.
  const empty = setSlot(start, 'k', 'n1', true, slotNote().catalog);
  const slot = nodeOf(empty, 'n1');
  assert.deepEqual([slot.slot, slot.name, slot.max, slot.mods, slot.rank, slot.fill], [true, '', null, null, 0, 'ice']);
  assert.equal(empty.sections[1].links, start.sections[1].links);
  assert.equal('skills' in empty, false);
  assert.equal(setSlot(empty, 'k', 'n1', false), empty, 'an empty slot has no skill to become');
  // Listed: the name stays and the note's definition applies.
  const listed = setSlot(start, 'k', 'n1', true, parseBuildNote('# Skills\n- Nova (max 2): Int +7'));
  assert.equal(nodeOf(listed, 'n1').name, 'Nova');
  // A skill that was the note's already keeps its name, even while the note can't be read.
  assert.equal(nodeOf(setSlot(start, 'k', 'n2', true), 'n2').name, 'Frost');
});

test('picking sets one rank; the last \u201c\u2212\u201d empties the slot, keeping links and fill', () => {
  const d = setSlot(slotBuild(), 'k', 'n1', true, slotNote().catalog); // empty
  const frost = setSlotSkill(d, 'k', 'n1', 'Frost');
  assert.deepEqual([nodeOf(frost, 'n1').name, nodeOf(frost, 'n1').rank, intOf(frost)], ['Frost', 1, 12]);
  const two = addRank(frost, 'k', 'n1', 1, 5);
  assert.equal(intOf(two), 14);
  const one = addRank(two, 'k', 'n1', -1, 5);
  assert.deepEqual([nodeOf(one, 'n1').name, nodeOf(one, 'n1').rank], ['Frost', 1]);
  const empty = addRank(one, 'k', 'n1', -1, 5);
  assert.deepEqual([nodeOf(empty, 'n1').name, nodeOf(empty, 'n1').rank, nodeOf(empty, 'n1').fill, intOf(empty)], ['', 0, 'ice', 10]);
  assert.equal(empty.sections[1].links, d.sections[1].links);
  assert.equal(addRank(empty, 'k', 'n1', -1, null), empty);
  assert.equal(setSlotSkill(d, 'k', 'n2', 'Spark'), d, 'a fixed node is not a slot');
  // An earlier build could hold a skill at no ranks: one "\u2212" empties it, "+" raises it.
  const held = setSlot(slotBuild(), 'k', 'n2', true);
  assert.equal(nodeOf(held, 'n2').rank, 0);
  assert.equal(nodeOf(addRank(held, 'k', 'n2', -1, 5), 'n2').name, '');
  assert.deepEqual([nodeOf(addRank(held, 'k', 'n2', 1, 5), 'n2').name, nodeOf(addRank(held, 'k', 'n2', 1, 5), 'n2').rank], ['Frost', 1]);
  // A skill the note no longer has can still be cleared.
  const gone = setSlotSkill(d, 'k', 'n1', 'Gone');
  assert.equal(nodeOf(addRank(gone, 'k', 'n1', -1, null), 'n1').name, '');
  // Ranks an empty slot kept from before are dropped on load.
  const kept = structuredClone(d);
  nodeOf(kept, 'n1').rank = 3;
  assert.equal(nodeOf(normalizeData(kept), 'n1').rank, 0);
  // A fixed skill at no ranks is left alone by "\u2212".
  assert.equal(addRank(slotBuild(), 'k', 'n2', -1, 5).sections[1].nodes[1].name, 'Frost');
});

test('a slot turns back into the skill it holds', () => {
  const slot = setSlotSkill(setSlot(slotBuild(), 'k', 'n2', true), 'k', 'n2', 'Spark');
  const fixed = setSlot(slot, 'k', 'n2', false);
  assert.deepEqual([nodeOf(fixed, 'n2').name, nodeOf(fixed, 'n2').max, 'slot' in nodeOf(fixed, 'n2')], ['Spark', null, false]);
});

test('rows that kept definitions beside the slots load without them', () => {
  const old = { ...setSlotSkill(setSlot(slotBuild(), 'k', 'n2', true), 'k', 'n2', 'Gone'), skills: [{ name: 'Gone', max: 2, mods: [] }] };
  const d = normalizeData(JSON.parse(JSON.stringify(old)));
  assert.equal('skills' in d, false);
  assert.equal(nodeOf(d, 'n2').name, 'Gone');
  assert.equal(resolveNode(9, nodeOf(d, 'n2'), slotNote()).status, 'entry-missing');
  assert.doesNotThrow(() => [null, 'x', [null]].forEach((skills) => computeStats(normalizeData({ ...old, skills }), slotNote())));
});

test('slots do not count as the skill being in the tree; a new data note lists their picks', () => {
  let d = setSlotSkill(addSkillSlot(slotBuild(), 'k'), 'k', 'n3', 'Spark');
  assert.equal(addNoteSkills(d, 'k', ['Spark']).sections[1].nodes.length, 4);
  const seed = seedBuildNote(d);
  assert.match(seed, /^- Nova \(max 4, Ice\): Int \+1$/m);
  assert.match(seed, /^- Spark$/m);
  const linked = linkToNote(d, parseBuildNote(seed));
  assert.deepEqual([nodeOf(linked, 'n1').max, nodeOf(linked, 'n1').mods], [null, null]);
  assert.deepEqual(skillChoices({ status: 'ok', catalog: parseBuildNote(seed) }).map((s) => s.name), ['Nova', 'Frost', 'Spark']);
});

// ── Grid size and slot icons ─────────────────────────────────────────────────
const gear = (...types) => {
  let d = addSection(emptyBuildData(), 'equipment');
  d = setColumns(d, 'sec1', 3);
  for (const type of types) d = addSlot(d, 'sec1', { type });
  return d;
};
const grid = (d) => d.sections[0];
const reading = (d) => [...grid(d).slots].sort((a, b) => a.row - b.row || a.col - b.col).map((s) => `${s.type}@${s.col},${s.row}`);
const LIST = ['Weapon 1', 'Weapon 2 / Shield', 'Headgear', 'Armor', 'Gloves', 'Boots'];

test('one column by six rows lists the slots in their reading order', () => {
  const d = setColumns(gear(...LIST), 'sec1', 1);
  assert.equal(grid(d).columns, 1);
  assert.deepEqual(reading(d), LIST.map((t, i) => `${t}@0,${i}`));
  const six = setRows(d, 'sec1', 6);
  assert.equal(grid(six).rows, 6);
  assert.equal(grid(six).slots, grid(d).slots, 'nothing had to move');
  assert.equal(firstFreeCell(grid(six)), null);
  assert.equal(addSlot(six, 'sec1', { type: 'Ring' }), six, 'a full grid takes no more');
  assert.equal(moveSlot(six, 'sec1', 'sl1', 0, 6), six, 'outside the rows');
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(six))), six);
});

test('shrinking moves slots or changes nothing, and never drops one', () => {
  const d = gear(...LIST); // 3 columns, 2 rows
  assert.equal(setRows(d, 'sec1', 1), d, 'six slots need two rows of three');
  const one = setColumns(setRows(d, 'sec1', 2), 'sec1', 2);
  assert.deepEqual([grid(one).columns, grid(one).rows, grid(one).slots.length], [2, 3, 6], 'the set rows grow');
  let gaps = addSlot(setColumns(gear(), 'sec1', 1), 'sec1', { type: 'A', col: 0, row: 0 });
  gaps = addSlot(addSlot(gaps, 'sec1', { type: 'B', col: 0, row: 2 }), 'sec1', { type: 'C', col: 0, row: 4 });
  assert.deepEqual(reading(setRows(gaps, 'sec1', 3)), ['A@0,0', 'B@0,1', 'C@0,2']);
  assert.deepEqual(reading(setRows(gaps, 'sec1', 5)), reading(gaps), 'gaps stay while everything fits');
  const auto = setRows(setRows(d, 'sec1', 4), 'sec1', 0);
  assert.equal('rows' in grid(auto), false);
  let many = gear();
  for (let i = 0; i < 60; i += 1) many = addSlot(many, 'sec1', { type: `S${i}` });
  assert.equal(setColumns(many, 'sec1', 1), many, 'sixty slots cannot be one column of fifty rows');
});

test('a row count that would hide a slot is raised on load', () => {
  const raw = { version: 3, sections: [{ id: 'e', type: 'equipment', columns: 1, rows: 1, slots: [{ id: 'sl1', type: 'A', col: 0, row: 3, item: '' }] }] };
  assert.equal(normalizeData(raw).sections[0].rows, 4);
  assert.equal('rows' in normalizeData({ ...raw, sections: [{ ...raw.sections[0], rows: 'x' }] }).sections[0], false);
});

test('slot types get their icon from their text', () => {
  const kinds = {
    weapon: ['Weapon 1', 'weapon2', 'Main hand', 'Great Sword', 'Bow'],
    shield: ['Weapon 2 / Shield', 'Off-hand', 'Buckler'],
    armor: ['Armor', 'Body armour', 'Chest'], headgear: ['Headgear', 'Helm', 'Hat'], gloves: ['Gloves', 'Hands'],
    boots: ['Boots', 'Feet'], ring: ['Ring', 'Rings 2'], amulet: ['Amulet', 'Necklace'],
    generic: ['Trinket', 'String', 'Forearm guard', '', undefined],
  };
  for (const [kind, types] of Object.entries(kinds)) for (const type of types) assert.equal(slotKind(type), kind, String(type));
});

// ── Colours from the data note ───────────────────────────────────────────────
test('a note skill can name its colour; other brackets stay in the name', () => {
  const { skills } = parseBuildNote(['# Skills',
    '- Frost Bolt (max 5, Ice): Cold +5%', '- Ember (FIRE)', '- Tide (water, max 2)', '- Odd (max 3, Icy): Int +1',
    '- Guard (Passive): Int +1', '- Mix (max 2, blue, loud)', '- Plain (max 2)', '- Two Words (max 2, )'].join('\n'));
  const read = (name) => { const s = skills.get(name.toLowerCase()); return s && [s.name, s.max, s.fill, s.unknownFill]; };
  assert.deepEqual(read('Frost Bolt'), ['Frost Bolt', 5, 'ice', undefined]);
  assert.deepEqual(read('Ember'), ['Ember', 1, 'fire', undefined]);
  assert.deepEqual(read('Tide'), ['Tide', 2, 'water', undefined]);
  assert.deepEqual(read('Odd'), ['Odd', 3, undefined, 'Icy']);
  assert.deepEqual(read('Guard (Passive)'), ['Guard (Passive)', 1, undefined, undefined]);
  assert.deepEqual(read('Mix'), ['Mix', 2, 'blue', 'loud']);
  assert.deepEqual(read('Two Words'), ['Two Words', 2, undefined, undefined]);
  assert.equal('fill' in skills.get('plain'), false);
});

test('a node\u2019s own fill wins over the note\u2019s, can be none, and clears back to it', () => {
  const note = { status: 'ok', catalog: parseBuildNote('# Skills\n- Frost (max 5, Ice): Int +2') };
  let d = slotBuild();
  const painted = (data) => nodeFill(nodeOf(data, 'n2'), resolveNode(9, nodeOf(data, 'n2'), note));
  assert.equal(painted(d), 'ice');
  d = setNodeFill(d, 'k', 'n2', 'fire');
  assert.equal(painted(d), 'fire');
  d = setNodeFill(d, 'k', 'n2', NO_FILL);
  assert.equal(painted(d), '');
  assert.equal(nodeOf(normalizeData(d), 'n2').fill, NO_FILL, 'kept through saving');
  d = setNodeFill(d, 'k', 'n2', '');
  assert.deepEqual([painted(d), 'fill' in nodeOf(d, 'n2')], ['ice', false]);
  // An empty slot has no skill to take a colour from; a pick brings it.
  const slot = addSkillSlot(d, 'k');
  const fresh = slot.sections[1].nodes.at(-1);
  assert.equal(nodeFill(fresh, resolveNode(9, fresh, note)), '');
  const picked = setSlotSkill(slot, 'k', fresh.id, 'Frost').sections[1].nodes.at(-1);
  assert.equal(nodeFill(picked, resolveNode(9, picked, note)), 'ice');
});

test('a new data note carries the build\u2019s colours and then governs them', () => {
  const d = setNodeFill(setNodeFill(slotBuild(), 'k', 'n2', 'fire'), 'k', 'n1', 'dark');
  const seed = seedBuildNote(d);
  assert.match(seed, /^- Nova \(max 4, Dark\): Int \+1$/m);
  assert.match(seed, /^- Frost \(Fire\)$/m);
  const linked = linkToNote(d, parseBuildNote(seed));
  assert.deepEqual(['fill' in nodeOf(linked, 'n1'), 'fill' in nodeOf(linked, 'n2'), nodeOf(linked, 'n1').max], [false, false, null]);
  assert.equal(parseBuildNote(seed).skills.get('nova').fill, 'dark');
  // A slot's colour stays the slot's.
  const slot = setSlot(d, 'k', 'n2', true);
  assert.match(seedBuildNote(slot), /^- Frost$/m);
  assert.equal(nodeOf(linkToNote(slot, parseBuildNote(seedBuildNote(slot))), 'n2').fill, 'fire');
});

test('a renamed item is carried into the slots of its type only', () => {
  const data = normalizeData({ sections: [{ id: 'e', type: 'equipment', slots: [
    { id: '1', type: 'Ring', col: 0, row: 0, item: 'Band' }, { id: '2', type: 'ring', col: 1, row: 0, item: 'band' },
    { id: '3', type: 'Weapon', col: 2, row: 0, item: 'Band' },
  ] }] });
  assert.deepEqual(itemUses(data, 'Ring', 'Band'), [{ title: 'Equipment', slots: 2 }]);
  const next = renameItemPicks(data, 'Ring', 'Band', 'Signet');
  assert.deepEqual(next.sections[0].slots.map((s) => s.item), ['Signet', 'Signet', 'Band']);
  assert.equal(renameItemPicks(data, 'Ring', 'Gone', 'x'), data);
  assert.deepEqual(itemUses(data, 'Amulet', 'Band'), []);
});

const treeAt = (...spots) => normalizeData({ sections: [{ id: 'k', type: 'skills', links: [],
  nodes: spots.map(([x, y], i) => ({ id: `n${i + 1}`, name: `S${i + 1}`, x, y, rank: 0, max: 1, mods: [] })) }] });
const spots = (data) => data.sections[0].nodes.map((n) => [n.x, n.y]);

test('a node placed right or below moves alone, on the grid', () => {
  const data = treeAt([20, 20], [203, 25]);
  const out = placeNode(data, 'k', 'n1', 604, 396);
  assert.deepEqual([spots(out.data), out.shift], [[[600, 400], [203, 25]], { x: 0, y: 0 }]);
  assert.equal(placeNode(data, 'k', 'n1', 22, 18).data, data);
  assert.equal(placeNode(data, 'k', 'gone', 0, 0).data, data);
});

test('past the left or top edge the whole tree shifts, keeping its shape', () => {
  const data = treeAt([20, 20], [203, 25], [20, 200]);
  const left = placeNode(data, 'k', 'n1', -97, 20);
  assert.deepEqual([spots(left.data), left.shift], [[[0, 20], [303, 25], [120, 200]], { x: 100, y: 0 }]);
  const up = placeNode(data, 'k', 'n2', 200, -40);
  assert.deepEqual([spots(up.data), up.shift], [[[20, 60], [200, 0], [20, 240]], { x: 0, y: 40 }]);
  const both = placeNode(data, 'k', 'n3', -10, -10);
  assert.deepEqual([spots(both.data), both.shift], [[[30, 30], [213, 35], [0, 0]], { x: 10, y: 10 }]);
});

test('no shift takes a node past the position limit', () => {
  const data = treeAt([0, 0], [3987, 4000]);
  assert.deepEqual(dragSpot(data.sections[0].nodes, 'n1', -500, -500), { x: -10, y: 0 });
  const out = placeNode(data, 'k', 'n1', -500, -500);
  assert.deepEqual(spots(out.data), [[0, 0], [3997, 4000]]);
  assert.deepEqual(spots(placeNode(data, 'k', 'n1', 9999, 9999).data)[0], [4000, 4000]);
  // Alone, a node can go anywhere within the limit, either way.
  assert.deepEqual(placeNode(treeAt([50, 50]), 'k', 'n1', -9999, 0), { data: treeAt([0, 0]), shift: { x: 4000, y: 0 } });
});

test('stat columns: one by default and not stored, up to four', () => {
  let d = addSection(emptyBuildData(), 'attributes');
  const id = d.sections[0].id;
  assert.equal('columns' in d.sections[0], false);
  assert.equal(setStatColumns(d, id, 1), d);
  d = setStatColumns(d, id, 3);
  assert.equal(d.sections[0].columns, 3);
  assert.equal(setStatColumns(d, id, 9).sections[0].columns, 4);
  assert.equal('columns' in setStatColumns(d, id, 1).sections[0], false);
  assert.equal(normalizeData(d).sections[0].columns, 3);
  const stored = (columns) => normalizeData({ ...d, sections: [{ ...d.sections[0], columns }] }).sections[0];
  assert.equal(stored(9).columns, 4);
  for (const columns of [undefined, null, 1, 0, -2, 2.5, '3']) assert.equal('columns' in stored(columns), false);
});
