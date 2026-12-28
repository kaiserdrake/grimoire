import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChanges, entryProblem, readCatalog } from '../src/utils/noteCatalog.mjs';
import { parseBuildNote } from '../src/utils/buildShared.mjs';
import { emptyBuildData, seedBuildNote } from '../src/utils/buildCalc.mjs';
import { diffPaste } from '../src/utils/noteImport.mjs';

// One change at a time; bulk ones are further down.
const listNoteSkills = (content) => readCatalog(content).skills;
const listNoteGroups = (content) => readCatalog(content).groups;
const skillProblem = (fields) => entryProblem('skill', fields);
const addNoteSkill = (content, fields) => applyChanges(content, [{ kind: 'skill', add: fields }]);
const ref = (name, block) => ({ id: `skill:${name.toLowerCase()}`, name, block });
const updateNoteSkill = (content, name, block, fields) => applyChanges(content, [{ ref: ref(name, block), fields }]);
const removeNoteSkill = (content, name, block) => applyChanges(content, [{ ref: ref(name, block), remove: true }]);

const NOTE = [
  '---', 'title: x', '# Skills', '---',
  'Some   prose that is not recognised.\t', '',
  '# Attributes', '- Int: 45', '',
  '# Skills', 'How these work:', '',
  '## Frost', '- **Frost Bolt** (max 5, Ice): Cold damage +5%, **stuns**', '  First line.', '', '  ![](/uploads/a.png)',
  '* :icon[snow] Nova (max 4) : Int +1   ', '- [x] Spark', '', '', '```', '- Not a skill', '```', 'trailing text  ',
  '# Items', '## Ring', '- Band: Int +1', '',
].join('\n');
const get = (content, name) => listNoteSkills(content).find((s) => s.name === name);
const form = (skill, changes) => ({ ...skill, ...changes });
const edit = (content, name, changes) => updateNoteSkill(content, name, get(content, name).block, form(get(content, name), changes));
const newSkill = (changes) => ({ name: 'Ember', max: 3, fill: 'fire', modsText: 'Int +2', description: 'Hot.\n\n# not a heading', ...changes });
// Every line that differs, so "only the touched entry changed" is checked byte by byte.
const around = (before, after, removed, added) => {
  const a = before.split(/(?<=\n)/);
  const b = after.split(/(?<=\n)/);
  let head = 0;
  while (head < a.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  assert.deepEqual([a.slice(head, a.length - tail), b.slice(head, b.length - tail)], [removed, added]);
};

test('the listed skills carry what the form edits', () => {
  const bolt = get(NOTE, 'Frost Bolt');
  assert.deepEqual([bolt.max, bolt.fill, bolt.modsText, bolt.description],
    [5, 'ice', 'Cold damage +5%, **stuns**', 'First line.\n\n![](/uploads/a.png)']);
  assert.deepEqual(listNoteSkills(NOTE).map((s) => s.name), ['Frost Bolt', 'Nova', 'Spark']);
  assert.deepEqual(listNoteSkills(''), []);
});

test('saving an unchanged form changes nothing', () => {
  for (const s of listNoteSkills(NOTE)) assert.equal(updateNoteSkill(NOTE, s.name, s.block, s).content, NOTE, s.name);
});

test('an edit rewrites only the line that changed, keeping how the name was written', () => {
  around(NOTE, edit(NOTE, 'Frost Bolt', { max: 6 }).content,
    ['- **Frost Bolt** (max 5, Ice): Cold damage +5%, **stuns**\n'], ['- **Frost Bolt** (max 6, Ice): Cold damage +5%, **stuns**\n']);
  around(NOTE, edit(NOTE, 'Nova', { fill: 'dark' }).content,
    ['* :icon[snow] Nova (max 4) : Int +1   \n'], ['* :icon[snow] Nova (max 4, Dark): Int +1\n']);
  around(NOTE, edit(NOTE, 'Spark', { name: 'Big Spark', modsText: 'Int +9' }).content,
    ['- [x] Spark\n'], ['- [x] Big Spark: Int +9\n']);
  around(NOTE, edit(NOTE, 'Nova', { name: 'Supernova' }).content,
    ['* :icon[snow] Nova (max 4) : Int +1   \n'], ['* :icon[snow] Supernova (max 4): Int +1\n']);
});

test('a description alone leaves the first line as it was', () => {
  around(NOTE, edit(NOTE, 'Nova', { description: 'Boom.\n## loud' }).content,
    [], ['  Boom.\n', '    ## loud\n']);
  const emptied = edit(NOTE, 'Frost Bolt', { description: '' }).content;
  around(NOTE, emptied, ['  First line.\n', '\n', '  ![](/uploads/a.png)\n'], []);
  // A "#" line reads and writes back the same.
  const hashed = edit(NOTE, 'Nova', { description: 'a\n# b' }).content;
  assert.equal(edit(hashed, 'Nova', { description: 'a\n# b\nc' }).content, hashed.replace('    # b\n', '    # b\n  c\n'));
  assert.equal(parseBuildNote(emptied).skills.get('frost bolt').max, 5);
});

test('a new skill goes after the last one of its group', () => {
  const { content } = addNoteSkill(NOTE, newSkill({ group: 'frost' }));
  around(NOTE, content, [], ['- Ember (max 3, Fire): Int +2\n', '  Hot.\n', '\n', '    # not a heading\n']);
  assert.equal(content.indexOf('- Ember') > content.indexOf('- [x] Spark\n'), true);
  assert.equal(content.indexOf('- Ember') < content.indexOf('```'), true);
  assert.equal(get(content, 'Ember').description, 'Hot.\n\n# not a heading');
});

test('"# Skills" is added when missing; line endings and the last newline are kept', () => {
  const add = (text) => addNoteSkill(text, newSkill({ description: '' })).content;
  const line = '- Ember (max 3, Fire): Int +2';
  assert.equal(add(''), `# Skills\n\n${line}\n`);
  assert.equal(add('# Items\n## Ring\n- Band\n'), `# Items\n## Ring\n- Band\n\n# Skills\n\n${line}\n`);
  assert.equal(add('# Attributes\r\n- Int: 1'), `# Attributes\r\n- Int: 1\r\n\r\n# Skills\r\n\r\n${line}`);
  assert.equal(add('# Skills\r\n\r\n# Items\r\n'), `# Skills\r\n\r\n${line}\r\n\r\n# Items\r\n`);
  assert.equal(add('# Skills\nAbout.\n'), `# Skills\nAbout.\n\n${line}\n`);
  assert.equal(add('# Skills'), `# Skills\n\n${line}`);
  assert.equal(add('# Skills\r- A\r'), `# Skills\r- A\r${line}\r`);
});

test('CRLF notes stay CRLF through edit and delete', () => {
  const crlf = NOTE.replace(/\n/g, '\r\n');
  assert.equal(edit(crlf, 'Frost Bolt', { max: 6, description: 'a\nb' }).content,
    edit(NOTE, 'Frost Bolt', { max: 6, description: 'a\nb' }).content.replace(/\n/g, '\r\n'));
  assert.equal(removeNoteSkill(crlf, 'Nova', get(crlf, 'Nova').block).content,
    removeNoteSkill(NOTE, 'Nova', get(NOTE, 'Nova').block).content.replace(/\n/g, '\r\n'));
});

test('delete removes just the entry', () => {
  around(NOTE, removeNoteSkill(NOTE, 'Frost Bolt', get(NOTE, 'Frost Bolt').block).content,
    ['- **Frost Bolt** (max 5, Ice): Cold damage +5%, **stuns**\n', '  First line.\n', '\n', '  ![](/uploads/a.png)\n'], []);
  const tail = '# Skills\n- A\n- B\n  b';
  assert.equal(removeNoteSkill(tail, 'B', get(tail, 'B').block).content, '# Skills\n- A');
  // A second entry of the name takes over.
  const twice = '# Skills\n- A: Int +1\n- A: Int +2\n';
  assert.equal(removeNoteSkill(twice, 'A', get(twice, 'A').block).content, '# Skills\n- A: Int +2\n');
});

test('a newer change to the entry is never overwritten; one elsewhere is kept', () => {
  const opened = get(NOTE, 'Nova');
  const newer = NOTE.replace('Int +1   ', 'Int +7');
  for (const out of [updateNoteSkill(newer, 'Nova', opened.block, form(opened, { max: 2 })), removeNoteSkill(newer, 'Nova', opened.block)]) {
    assert.deepEqual([out.content, out.conflict], [undefined, true]);
  }
  const elsewhere = NOTE.replace('Int: 45', 'Int: 99');
  assert.equal(updateNoteSkill(elsewhere, 'Nova', opened.block, form(opened, { max: 2 })).content,
    elsewhere.replace('* :icon[snow] Nova (max 4) : Int +1   ', '* :icon[snow] Nova (max 2): Int +1'));
  assert.equal(removeNoteSkill(NOTE.replace('* :icon[snow] Nova (max 4) : Int +1   \n', ''), 'Nova', opened.block).conflict, true);
  assert.equal(addNoteSkill(NOTE, newSkill({ name: 'nova' })).conflict, true);
  assert.match(edit(NOTE, 'Nova', { name: 'spark' }).error, /already/);
});

test('what can’t be written back, or would disturb the note, is refused', () => {
  assert.match(skillProblem(newSkill({ name: ' ' })), /name/);
  assert.match(skillProblem(newSkill({ name: 'a: b' })), /:/);
  assert.match(skillProblem(newSkill({ max: 100 })), /Ranks/);
  assert.match(skillProblem(newSkill({ description: '```js' })), /code block/);
  assert.match(addNoteSkill(NOTE, newSkill({ name: '**Bold**' })).error, /reads back/);
  // Text left open would swallow the new entry.
  assert.match(addNoteSkill('# Skills\n```\nopen', newSkill()).error, /layout|safely/);
  // Indented text further down would become the new skill's description.
  assert.match(addNoteSkill('# Skills\nAbout:\n\n# Items\n', newSkill()).content, /Ember/);
});

test('brackets that are not a tag stay part of the name', () => {
  const note = '# Skills\n- Guard (Passive): Int +1\n- Odd (max 2, Icy)\n';
  assert.match(edit(note, 'Guard (Passive)', { max: 3 }).content, /^- Guard \(Passive\) \(max 3\): Int \+1$/m);
  assert.match(edit(note, 'Odd', { max: 3 }).content, /^- Odd \(max 3, Icy\)$/m);
  assert.match(edit(note, 'Odd', { fill: 'ice' }).content, /^- Odd \(max 2, Ice\)$/m);
  // A name that ends like a tag is followed by one.
  assert.match(addNoteSkill(note, newSkill({ name: 'Rank (max 9)', max: 1, fill: '', description: '' })).content,
    /^- Rank \(max 9\) \(max 1\): Int \+2$/m);
});

const GROUPED = [
  '# Skills', '', '- Loose', '', '## Fire', 'About fire.', '- Ember: Int +1', '  Hot.', '### Aside', '- Flare', '',
  '## Passives', '', '## Ice ##', '- Frost', '', '# Items', '## Ring', '- Band', '',
].join('\n');
const grouped = (content) => listNoteSkills(content).map((s) => [s.name, s.group]);

test('"## " headings under "# Skills" group the skills, and nothing else changes', () => {
  assert.deepEqual(grouped(GROUPED), [['Loose', ''], ['Ember', 'Fire'], ['Flare', 'Fire'], ['Frost', 'Ice']]);
  assert.deepEqual(listNoteGroups(GROUPED), ['Fire', 'Passives', 'Ice']);
  const read = parseBuildNote(GROUPED);
  assert.deepEqual([...read.types.keys()], ['ring']);
  assert.equal('group' in read.skills.get('loose'), false);
  // One group whatever the case or how often it is headed; the next "#" ends it.
  const twice = '# Skills\n## Fire\n- A\n# Attributes\n# Skills\n- B\n## FIRE\n- C\n- A';
  assert.deepEqual(grouped(twice), [['A', 'Fire'], ['B', ''], ['C', 'Fire']]);
  assert.deepEqual(listNoteGroups(twice), ['Fire']);
});

test('adding puts the skill in its group and leaves every other byte', () => {
  const add = (group) => addNoteSkill(GROUPED, { name: 'New', max: 1, fill: '', modsText: '', description: '', group }).content;
  around(GROUPED, add(''), [], ['- New\n']);
  assert.ok(add('').includes('- Loose\n- New\n\n## Fire'));
  assert.ok(add('fire').includes('- Flare\n- New\n\n## Passives'));
  assert.ok(add('Passives').includes('## Passives\n- New\n\n## Ice ##'));
  assert.ok(add('Ice').includes('- Frost\n- New\n\n# Items'));
  around(GROUPED, add('Dark Arts'), [], ['## Dark Arts\n', '- New\n', '\n']);
  assert.ok(add('Dark Arts').includes('- Frost\n\n## Dark Arts\n- New\n\n# Items'));
  assert.equal(addNoteSkill('', { name: 'New', max: 1, group: 'Fire' }).content, '# Skills\n\n## Fire\n- New\n');
  assert.equal(addNoteSkill('# Skills\n## Fire\n- A', { name: 'New', max: 1 }).content, '# Skills\n\n- New\n## Fire\n- A');
});

test('editing keeps the group; another group moves only that entry, headings stay', () => {
  around(GROUPED, edit(GROUPED, 'Ember', { max: 2 }).content, ['- Ember: Int +1\n'], ['- Ember (max 2): Int +1\n']);
  // Without a group given, it stays where it is.
  const { group, ...unsaid } = get(GROUPED, 'Ember');
  assert.equal(updateNoteSkill(GROUPED, 'Ember', unsaid.block, unsaid).content, GROUPED);

  const moved = edit(GROUPED, 'Ember', { group: 'Passives' }).content;
  assert.equal(moved, GROUPED.replace('- Ember: Int +1\n  Hot.\n', '')
    .replace('## Passives\n', '## Passives\n- Ember: Int +1\n  Hot.\n'));
  const out = edit(GROUPED, 'Frost', { group: '' }).content;
  assert.ok(out.includes('- Loose\n- Frost\n\n## Fire'));
  assert.ok(out.includes('## Ice ##\n\n# Items'));
  const renamed = edit(GROUPED, 'Loose', { name: 'Cinder', max: 4, group: 'Fire' }).content;
  assert.deepEqual(grouped(renamed), [['Ember', 'Fire'], ['Flare', 'Fire'], ['Cinder', 'Fire'], ['Frost', 'Ice']]);

  const crlf = GROUPED.replace(/\n/g, '\r\n');
  assert.equal(edit(crlf, 'Ember', { group: 'Passives' }).content, moved.replace(/\n/g, '\r\n'));
  // The last entry of an unfinished note moves without gaining or losing a final newline.
  assert.equal(edit('# Skills\n## A\n## B\n- x', 'x', { group: 'A' }).content, '# Skills\n## A\n- x\n## B');
});

test('deleting the last of a group keeps its heading', () => {
  const content = removeNoteSkill(GROUPED, 'Frost', get(GROUPED, 'Frost').block).content;
  assert.equal(content, GROUPED.replace('- Frost\n', ''));
  assert.deepEqual(listNoteGroups(content), ['Fire', 'Passives', 'Ice']);
});

test('a group must read back as written', () => {
  const bad = (group) => skillProblem({ name: 'A', max: 1, group });
  assert.equal(bad('Fire & Ice'), '');
  assert.equal(bad(''), '');
  for (const group of ['**Fire**', 'Fire #', 'x'.repeat(41)]) assert.notEqual(bad(group), '', group);
});

// ── Items, attributes and several changes at once ────────────────────────────
const GEAR = [
  '# Attributes', '- Int: 10', '- Crit %: 5%', '', '# Items', '',
  '## Ring', '- **Band**: Int +1', '  Old and worn.', '  ![band](/uploads/band.png)', '',
  '- ![](/uploads/seal.png) Seal: Int +2', '- Plain', '', '## Weapon', '  ![](/uploads/stray.png)',
  '- Blade: Int +3 ![](https://x.test/blade.png)', '  Sharp.', '', '## Trinket', '', '# Skills', '- Spark', '',
].join('\n');
const item = (content, name, type) => readCatalog(content).items.find((i) => i.name === name && (!type || i.group === type));
const change = (content, name, fields) => applyChanges(content, [{ ref: item(content, name), fields }]);
const add = (content, kind, fields) => applyChanges(content, [{ kind, add: fields }]);

test('items are listed with their slot type, icon and text without picture lines', () => {
  const { items, types, attributes } = readCatalog(GEAR);
  assert.deepEqual(items.map((i) => [i.group, i.name, i.icon, i.modsText, i.description]), [
    ['Ring', 'Band', '/uploads/band.png', 'Int +1', 'Old and worn.'],
    ['Ring', 'Seal', '/uploads/seal.png', 'Int +2', ''],
    ['Ring', 'Plain', '', '', ''],
    ['Weapon', 'Blade', 'https://x.test/blade.png', 'Int +3', 'Sharp.'],
  ]);
  assert.deepEqual(types, ['Ring', 'Weapon', 'Trinket']);
  assert.deepEqual(attributes.map((a) => [a.name, a.modsText]), [['Int', '10'], ['Crit %', '5%']]);
});

test('an unchanged item is written back as it was', () => {
  for (const i of readCatalog(GEAR).items) assert.equal(applyChanges(GEAR, [{ ref: i, fields: i }]).content, GEAR, i.name);
});

test('item edits keep picture lines, inline pictures and every other byte', () => {
  around(GEAR, change(GEAR, 'Band', { modsText: 'Int +9' }).content, ['- **Band**: Int +1\n'], ['- **Band**: Int +9\n']);
  around(GEAR, change(GEAR, 'Band', { description: 'New.\n\nTwo.' }).content, ['  Old and worn.\n'], ['  New.\n', '\n', '  Two.\n']);
  around(GEAR, change(GEAR, 'Band', { description: '' }).content, ['  Old and worn.\n'], []);
  around(GEAR, change(GEAR, 'Seal', { name: 'Signet' }).content,
    ['- ![](/uploads/seal.png) Seal: Int +2\n'], ['- ![](/uploads/seal.png) Signet: Int +2\n']);
  around(GEAR, change(GEAR, 'Blade', { modsText: 'Int +4' }).content,
    ['- Blade: Int +3 ![](https://x.test/blade.png)\n'], ['- Blade: Int +4 ![](https://x.test/blade.png)\n']);
});

test('the icon changes where it is, is added after the text, or is removed', () => {
  around(GEAR, change(GEAR, 'Band', { icon: '/uploads/new.png' }).content,
    ['  ![band](/uploads/band.png)\n'], ['  ![band](/uploads/new.png)\n']);
  around(GEAR, change(GEAR, 'Band', { icon: '' }).content, ['  ![band](/uploads/band.png)\n'], []);
  around(GEAR, change(GEAR, 'Seal', { icon: '' }).content, ['- ![](/uploads/seal.png) Seal: Int +2\n'], ['- Seal: Int +2\n']);
  around(GEAR, change(GEAR, 'Blade', { icon: '' }).content,
    ['- Blade: Int +3 ![](https://x.test/blade.png)\n'], ['- Blade: Int +3\n']);
  around(GEAR, change(GEAR, 'Plain', { icon: '/uploads/p.png' }).content, [], ['  ![](/uploads/p.png)\n']);
  assert.match(change(GEAR, 'Plain', { icon: 'javascript:alert(1)' }).error, /image address/);
  assert.match(change(GEAR, 'Plain', { icon: '/uploads/a b.png' }).error, /image address/);
  const two = '# Items\n## Ring\n- A\n  ![](/uploads/1.png)\n  ![](/uploads/2.png)\n';
  assert.match(change(two, 'A', { icon: '' }).error, /more than one picture/);
});

test('a new item goes under its slot type; a new type at the end of the items', () => {
  const fields = { name: 'New', group: 'ring', modsText: 'Int +1', description: 'Shiny.', icon: '/uploads/n.png' };
  around(GEAR, add(GEAR, 'item', fields).content, [], ['- New: Int +1\n', '  Shiny.\n', '  ![](/uploads/n.png)\n']);
  assert.ok(add(GEAR, 'item', fields).content.includes('- Plain\n- New: Int +1'));
  assert.ok(add(GEAR, 'item', { name: 'Luck', group: 'Trinket' }).content.includes('## Trinket\n- Luck\n\n# Skills'));
  assert.ok(add(GEAR, 'item', { name: 'Cap', group: 'Head' }).content.includes('## Trinket\n\n## Head\n- Cap\n\n# Skills'));
  assert.equal(add('', 'item', { name: 'Cap', group: 'Head' }).content, '# Items\n\n## Head\n- Cap\n');
  assert.equal(add('## Ring\n- A\n', 'item', { name: 'Cap', group: 'Head' }).content, '## Ring\n- A\n\n## Head\n- Cap\n');
  assert.equal(add('# Skills\n- S\n', 'item', { name: 'Cap', group: 'Head' }).content,
    '# Skills\n- S\n\n# Items\n\n## Head\n- Cap\n');
  assert.match(add(GEAR, 'item', { name: 'band', group: 'Ring' }).error, /already has an item called “Band” under/);
  // The same name in another slot type is another item.
  assert.ok(add(GEAR, 'item', { name: 'Band', group: 'Weapon' }).content);
  assert.match(add(GEAR, 'item', { name: 'x' }).error, /slot type/);
});

test('attributes are added and their values changed', () => {
  around(GEAR, add(GEAR, 'attribute', { name: 'Luck', modsText: '3' }).content, [], ['- Luck: 3\n']);
  assert.ok(add(GEAR, 'attribute', { name: 'Luck', modsText: '3' }).content.includes('- Crit %: 5%\n- Luck: 3\n'));
  const [int] = readCatalog(GEAR).attributes;
  around(GEAR, applyChanges(GEAR, [{ ref: int, fields: { modsText: '12' } }]).content, ['- Int: 10\n'], ['- Int: 12\n']);
  assert.equal(add('# Items\n', 'attribute', { name: 'Luck', modsText: '3' }).content, '# Items\n\n# Attributes\n\n- Luck: 3\n');
});

test('bulk delete, move and recolour are one new text, all or nothing', () => {
  const skills = readCatalog(GROUPED).skills;
  const pick = (...names) => skills.filter((s) => names.includes(s.name));
  const removed = applyChanges(GROUPED, pick('Loose', 'Frost').map((ref) => ({ ref, remove: true }))).content;
  assert.equal(removed, GROUPED.replace('- Loose\n', '').replace('- Frost\n', ''));

  const moved = applyChanges(GROUPED, pick('Loose', 'Frost', 'Ember').map((ref) => ({ ref, fields: { group: 'Passives' } }))).content;
  assert.deepEqual(grouped(moved), [['Flare', 'Fire'], ['Loose', 'Passives'], ['Ember', 'Passives'], ['Frost', 'Passives']]);
  assert.deepEqual(listNoteGroups(moved), ['Fire', 'Passives', 'Ice']);
  assert.ok(moved.includes('## Passives\n- Loose\n- Ember: Int +1\n  Hot.\n- Frost\n'));

  const coloured = applyChanges(GROUPED, pick('Loose', 'Flare').map((ref) => ({ ref, fields: { fill: 'dark' } }))).content;
  assert.equal(coloured, GROUPED.replace('- Loose\n', '- Loose (Dark)\n').replace('- Flare\n', '- Flare (Dark)\n'));

  // One entry changed elsewhere stops the whole batch.
  const newer = GROUPED.replace('- Frost\n', '- Frost: Int +1\n');
  const out = applyChanges(newer, pick('Loose', 'Frost').map((ref) => ({ ref, remove: true })));
  assert.deepEqual([out.content, out.conflict], [undefined, true]);
});

test('bulk changes to items, from the first to the last line of a note', () => {
  const { items } = readCatalog(GEAR);
  const moved = applyChanges(GEAR, items.filter((i) => ['Band', 'Seal'].includes(i.name))
    .map((ref) => ({ ref, fields: { group: 'Trinket' } }))).content;
  assert.ok(moved.includes('## Trinket\n- **Band**: Int +1\n  Old and worn.\n  ![band](/uploads/band.png)\n- ![](/uploads/seal.png) Seal: Int +2\n'));
  assert.equal(item(moved, 'Band').group, 'Trinket');
  const bare = '## A\n- x\n## B\n- y';
  const all = readCatalog(bare).items;
  assert.equal(applyChanges(bare, all.map((ref) => ({ ref, remove: true }))).content, '## A\n## B');
  // Two entries can't be given one name, or one name moved onto another.
  const twins = '## A\n- x\n## B\n- x\n';
  assert.match(applyChanges(twins, [{ ref: readCatalog(twins).items[0], fields: { group: 'B' } }]).error, /already/);
});

test('several hundred entries change at once', () => {
  const big = `# Skills\n${Array.from({ length: 300 }, (_, i) => `- S${i} (max 5): Int +1\n  About ${i}.`).join('\n')}\n`;
  const { skills } = readCatalog(big);
  const moved = applyChanges(big, skills.filter((_, i) => i % 2).map((ref) => ({ ref, fields: { group: 'Odd' } })));
  assert.deepEqual(listNoteGroups(moved.content), ['Odd']);
  assert.equal(listNoteSkills(moved.content).filter((s) => s.group === 'Odd').length, 150);
  const left = readCatalog(moved.content).skills;
  assert.equal(applyChanges(moved.content, left.map((ref) => ({ ref, remove: true }))).content.includes('- S'), false);
});

// ── A new note (seedBuildNote): format examples in code blocks ──────────────
const blocks = (text) => text.match(/```example\n[^]*?\n```/g) ?? [];
const listed = (text) => {
  const c = parseBuildNote(text);
  return {
    attributes: [...c.attributes.values()].map((a) => a.name),
    types: [...c.types.values()].map((t) => `${t.name}: ${t.items.map((i) => i.name)}`),
    skills: [...c.skills.values()].map((s) => (s.group ? `${s.group}/${s.name}` : s.name)),
    groups: [...c.groups.values()],
  };
};

test('a new note shows the format without listing anything', () => {
  const text = seedBuildNote(emptyBuildData());
  assert.deepEqual(listed(text), { attributes: [], types: [], skills: [], groups: [] });
  // One under each heading, with a slot type and a group among them.
  assert.deepEqual(text.split(/^(?=# )/m).slice(1).map((part) => blocks(part).length), [1, 1, 1]);
  assert.match(blocks(text)[1], /^## /m);
  assert.match(blocks(text)[2], /^## /m);
  // The examples themselves read as entries once out of their block.
  const bare = parseBuildNote(`# Attributes\n${blocks(text)[0]}\n# Items\n${blocks(text)[1]}\n# Skills\n${blocks(text)[2]}`
    .replace(/^```.*$/gm, ''));
  assert.ok(bare.attributes.size && bare.types.size && bare.skills.size && bare.groups.size);
});

test('the Library adds to a new note, below its examples', () => {
  const empty = seedBuildNote(emptyBuildData());
  const add = (kind, fields) => ({ kind, add: fields });
  const { content, error } = applyChanges(empty, [
    add('attribute', { name: 'Might', modsText: '10' }),
    add('item', { name: 'Blade', group: 'Weapon', modsText: 'Might +1' }),
    add('skill', { name: 'Loose', modsText: 'Might +1' }),
    add('skill', { name: 'Ember', group: 'Flame', max: 3, modsText: 'Might +2' }),
  ]);
  assert.equal(error, undefined);
  assert.deepEqual(blocks(content), blocks(empty));
  assert.deepEqual(listed(content), {
    attributes: ['Might'], types: ['Weapon: Blade'], skills: ['Loose', 'Flame/Ember'], groups: ['Flame'],
  });
  for (const part of content.split(/^(?=# )/m).slice(1)) {
    assert.ok(part.indexOf('```example') < part.search(/^- (?!Example)/m));
  }
  // And to a slot type the new note already has.
  const typed = `${empty}`.replace('\n# Skills', '\n## Ring\n\n# Skills');
  const ring = applyChanges(typed, [add('item', { name: 'Band', group: 'Ring' })]);
  assert.match(ring.content, /## Ring\n- Band\n/);
  assert.deepEqual(listed(ring.content).types, ['Ring: Band']);
});

test('pasted imports go into a new note, and its examples are never imported', () => {
  const empty = seedBuildNote(emptyBuildData());
  const paste = '# Attributes\n- Might: 10\n# Items\n## Weapon\n- Blade: Might +1\n# Skills\n## Flame\n- Ember (max 3): Might +2\n';
  const { rows, warnings } = diffPaste(empty, paste);
  assert.deepEqual(rows.map((r) => [r.status, r.ticked]), [['new', true], ['new', true], ['new', true]]);
  assert.deepEqual(warnings, []);
  const { content } = applyChanges(empty, rows.map((r) => r.change));
  assert.deepEqual(blocks(content), blocks(empty));
  assert.deepEqual(listed(content), {
    attributes: ['Might'], types: ['Weapon: Blade'], skills: ['Flame/Ember'], groups: ['Flame'],
  });
  // The whole note copied, examples and all, alone or inside a chat's code block.
  for (const copied of [content, `\`\`\`\`markdown\n${content}\`\`\`\``, `\`\`\`md\n${content}\`\`\``]) {
    const read = diffPaste(empty, copied);
    assert.deepEqual(read.rows.map((r) => r.name), ['Might', 'Blade', 'Ember']);
    assert.deepEqual(read.warnings, []);
  }
  assert.deepEqual(diffPaste(content, empty).rows, []);
});
