import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffPaste, unfence } from '../src/utils/noteImport.mjs';
import { applyChanges, readCatalog } from '../src/utils/noteCatalog.mjs';
import { NOTE_EXAMPLE, noteFormatPrompt } from '../src/utils/noteFormat.mjs';

const NOTE = [
  'My own words stay.', '', '# Attributes', '- Int: 10', '', '# Items', '## Ring', '- Band: Int +1', '  Old.',
  '  ![](/uploads/band.png)', '- Loop: Int +2', '', '# Skills', '## Fire', '- Ember (max 3, Fire): Int +2', '  Hot.',
  '  ![](/uploads/ember.png)', '- Flare: Int +1', '',
].join('\n');
const apply = (content, pasted) => {
  const { rows } = diffPaste(content, pasted);
  return applyChanges(content, rows.filter((r) => r.ticked).map((r) => r.change));
};
const shown = (content, pasted) => diffPaste(content, pasted).rows.map((r) => [r.name, r.status, r.differs, r.ticked]);

test('a chat answer is read from its code block, however much is around it', () => {
  assert.equal(unfence('Here you go:\n- not this\n```markdown\n# Skills\n- A\n```\nEnjoy!'), '\n# Skills\n- A');
  assert.equal(unfence('# Skills\n- A\n```'), '# Skills\n- A');
  assert.equal(unfence('```\n# Skills\n- A'), '\n# Skills\n- A');
  assert.equal(unfence('# Skills\r\n- A'), '# Skills\n- A');
});

test('the same entries are unchanged, and nothing is applied', () => {
  assert.deepEqual(diffPaste(NOTE, NOTE).rows.map((r) => r.status), ['same', 'same', 'same', 'same', 'same']);
  assert.equal(apply(NOTE, NOTE).content, NOTE);
});

test('a part of a file adds and changes; what it leaves out stays', () => {
  const paste = '# Skills\n- Ember (max 5): Int +3\n- Flare: int +1\n- Spark (Ice)\n';
  assert.deepEqual(shown(NOTE, paste), [
    ['Ember', 'changed', ['max', 'modsText'], true], ['Flare', 'same', [], false], ['Spark', 'new', [], true],
  ]);
  const { content } = apply(NOTE, paste);
  assert.equal(content, NOTE.replace('- Ember (max 3, Fire): Int +2', '- Ember (max 5, Fire): Int +3')
    .replace('# Skills\n', '# Skills\n\n- Spark (Ice)\n'));
});

test('a slot type alone is items; descriptions change and picture lines stay', () => {
  const paste = '## Ring\n- Band\n  Polished.\n- Stud: Int +1\n  ![](/uploads/stud.png)\n';
  assert.deepEqual(shown(NOTE, paste), [['Band', 'changed', ['description'], true], ['Stud', 'new', [], true]]);
  const { content } = apply(NOTE, paste);
  assert.equal(content, NOTE.replace('  Old.\n', '  Polished.\n')
    .replace('- Loop: Int +2\n', '- Loop: Int +2\n- Stud: Int +1\n  ![](/uploads/stud.png)\n'));
  // A skill's pictures are part of its description, and a paste need not repeat them.
  const skill = apply(NOTE, '# Skills\n- Ember\n  Warmer.\n').content;
  assert.equal(skill, NOTE.replace('  Hot.\n', '  Warmer.\n'));
  // Another image replaces the icon where it is.
  assert.equal(apply(NOTE, '## Ring\n- Band\n  ![](/uploads/2.png)\n').content, NOTE.replace('band.png', '2.png'));
});

test('a group moves a skill, a new one is headed; attribute values change only when ticked', () => {
  const paste = '# Attributes\n- Int: 99\n- Luck: 1\n# Skills\n## Light\n- Flare\n- Beam\n';
  assert.deepEqual(shown(NOTE, paste), [
    ['Int', 'changed', ['modsText'], false], ['Luck', 'new', [], true],
    ['Flare', 'changed', ['group'], true], ['Beam', 'new', [], true],
  ]);
  const { content } = apply(NOTE, paste);
  assert.ok(content.includes('- Int: 10\n- Luck: 1\n'));
  assert.ok(content.includes('## Light\n- Flare: Int +1\n- Beam\n') || content.includes('## Light\n- Beam\n- Flare: Int +1\n'));
  assert.ok(!content.includes('## Fire\n- Ember (max 3, Fire): Int +2\n  Hot.\n  ![](/uploads/ember.png)\n- Flare'));
});

test('a whole file fills an empty note, readably', () => {
  const { content } = apply('', noteFormatPrompt().slice(noteFormatPrompt().indexOf('```markdown')));
  const got = readCatalog(content);
  const want = readCatalog(NOTE_EXAMPLE);
  for (const kind of ['attributes', 'items', 'skills']) {
    assert.deepEqual(got[kind].map((e) => [e.group, e.name, e.modsText, e.description, e.max, e.fill]),
      want[kind].map((e) => [e.group, e.name, e.modsText, e.description, e.max, e.fill]), kind);
  }
  assert.deepEqual(diffPaste(content, NOTE_EXAMPLE).rows.filter((r) => r.status !== 'same'), []);
});

test('doubtful, unreadable and repeated lines are pointed out', () => {
  const { rows, warnings } = diffPaste(NOTE, '- loose\n## Fire\n- Blaze (max 3)\n# Skills\n- A (max 2, Icy): Wit +1\n- a\n');
  assert.deepEqual(rows.map((r) => [r.kind, r.status, r.ticked]), [['item', 'new', false], ['skill', 'new', true]]);
  const all = warnings.join('\n');
  for (const part of [/1 list line was not read/, /Listed twice.*a/, /“Fire” is read as an item slot type/,
    /Unknown colour, ignored: A \(Icy\)/, /No attribute named Wit/]) assert.match(all, part);
  assert.deepEqual(diffPaste(NOTE, 'no list here'), { rows: [], warnings: [] });
});

test('a note that changed since the preview is left alone', () => {
  const { rows } = diffPaste(NOTE, '# Skills\n- Ember (max 5)\n- Spark\n');
  const changes = rows.filter((r) => r.ticked).map((r) => r.change);
  assert.equal(applyChanges(NOTE.replace('Int +2\n  Hot', 'Int +7\n  Hot'), changes).conflict, true);
  assert.equal(applyChanges(`${NOTE}- Spark\n`, changes).conflict, true);
});
