import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNoteSkill, listNoteSkills, removeNoteSkill, skillProblem, updateNoteSkill } from '../src/utils/noteSkills.mjs';
import { parseBuildNote } from '../src/utils/buildShared.mjs';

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

test('a new skill goes after the last one under "# Skills"', () => {
  const { content } = addNoteSkill(NOTE, newSkill());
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
