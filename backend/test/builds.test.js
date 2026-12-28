import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  LIMITS, MAX_EXPANDED, buildToMarkdown, embeddedBuildIds, emptyBuildData, expandBuildBlocks, normalizeData, parseBuildNote,
  validateBuildInput,
} from '../src/builds.js';
import { nameKey, parseModifiers } from '../src/buildShared.js';

const shared = new URL('../../frontend/src/utils/buildShared.mjs', import.meta.url);
test('the shared module is the same file in frontend and backend', { skip: !existsSync(shared) }, () => {
  assert.equal(readFileSync(new URL('../src/buildShared.js', import.meta.url), 'utf8'), readFileSync(shared, 'utf8'));
});

const data = () => ({
  version: 3,
  noteId: 9,
  sections: [
    { id: 'sec1', type: 'attributes', title: 'Core', width: 'half', stats: [
      { id: 's1', name: 'Int', base: null, suffix: '' }, { id: 's2', name: 'Crit %', base: 12, suffix: '%' },
      { id: 's3', name: 'Luck', base: null, suffix: '' }] },
    { id: 'sec2', type: 'equipment', title: 'Gear', width: 'half', columns: 6, slots: [
      { id: 'sl1', type: 'Head', col: 0, row: 0, item: 'Frost Crown' },
      { id: 'sl2', type: 'Ring', col: 1, row: 0, item: '' },
      { id: 'sl3', type: 'Ring', col: 2, row: 0, item: 'Lost | Ring' }] },
    { id: 'sec3', type: 'skills', title: 'Tree', width: 'full', pointCap: 5, nodes: [
      { id: 'n1', name: 'Focus', x: 20, y: 20, rank: 2, max: null, mods: null },
      { id: 'n2', name: 'Nova', x: 200, y: 20, rank: 0, max: 1, mods: [{ stat: 'Int', value: 1, unit: '' }] },
      { id: 'n3', name: 'Gone', x: 380, y: 20, rank: 1, max: null, mods: null }],
    links: [{ id: 'l1', from: 'n1', to: 'n2', kind: 'arrow' }, { id: 'l2', from: 'n2', to: 'n3', kind: 'line' }] },
  ],
});

const NOTE = [
  '# Attributes', '- Int: 45', '- Unused Attribute: 3',
  '# Items', '## Head', '- Frost Crown: Int +8, *glows*', '  boss | drop', '  rare', '- Spare Hat: Int +99',
  '## Ring', '- Unworn Ring: Int +50',
  '# Skills', '- Focus (max 3): Int +1', '  Calm | clear.', '- Unused Skill (max 9): Int +70',
].join('\n');
const notes = () => new Map([[9, { status: 'ok', catalog: parseBuildNote(NOTE) }]]);

const check = (d) => validateBuildInput({ name: 'x', data: d });
// The sample with one change made to it.
const changed = (fn) => { const d = data(); fn(d, ...d.sections); return check(d); };

test('create defaults to an empty build and trims names', () => {
  const v = validateBuildInput({ name: '  Frost  ' });
  assert.equal(v.ok, true);
  assert.deepEqual(v.value, { name: 'Frost', subtitle: '', data: emptyBuildData() });
});

test('a valid build round-trips; unknown fields are dropped', () => {
  const v = changed((d, attributes) => { d.junk = 1; attributes.stats[0].junk = 2; });
  assert.equal(v.ok, true, v.message);
  assert.deepEqual(v.value.data, data());
  assert.equal(changed((d) => { d.noteId = null; }).value.data.noteId, null);
});

test('a skill fill is one of the named colours or nothing', () => {
  const fill = (value) => changed((d, a, e, s) => { s.nodes[0].fill = value; });
  for (const ok of ['purple', 'fire', 'water', 'ice', 'lightning', 'earth', 'wind', 'nature', 'poison', 'light', 'dark']) {
    assert.equal(fill(ok).value.data.sections[2].nodes[0].fill, ok);
  }
  for (const none of ['', null]) assert.equal('fill' in fill(none).value.data.sections[2].nodes[0], false);
  for (const bad of ['pink', '#fff', 'url(//x)', 'red; color: red', 3, ['red'], {}]) {
    assert.equal(fill(bad).ok, false, JSON.stringify(bad));
  }
});

test('old rows are converted into data that can be saved', () => {
  const gear = (id, noteId) => ({ id, type: 'equipment', width: 'full', noteId, columns: 6, slots: [] });
  const nodes = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, name: `S${i}`, x: 0, y: 0, rank: 0, max: 1, mods: [], requires: ['n0', 'n1', 'n2', 'n3'] }));
  const old = { version: 2, sections: [gear('a', 9), gear('b', 11), { id: 'k', type: 'skills', width: 'full', pointCap: 0, nodes }] };
  const v = check(normalizeData(old));
  assert.equal(v.ok, true, v.message);
  assert.equal(v.value.data.sections[1].oldNoteId, 11);
  assert.equal(v.value.data.sections[2].links.length, LIMITS.links);
  assert.equal(changed((d, a, e) => { e.oldNoteId = 'x'; }).ok, false);
});

test('a note is only read for the builds that could be shown', () => {
  const content = Array.from({ length: MAX_EXPANDED + 20 }, (_, i) => `\`\`\`build\nid: ${i + 1}\n\`\`\``).join('\n\n');
  assert.equal(embeddedBuildIds(content).length, MAX_EXPANDED);
});

test('tree style and link kind are optional and limited', () => {
  const tree = (patch) => changed((d, a, e, s) => Object.assign(s, patch));
  const saved = (patch) => tree(patch).value.data.sections[2];
  assert.deepEqual([saved({ style: 'spheres', linkKind: 'line' }).style, saved({ linkKind: 'arrow' }).linkKind], ['spheres', 'arrow']);
  assert.equal('style' in saved({ style: 'cards' }), false);
  assert.equal(tree({ style: 'grid' }).ok, false);
  assert.equal(tree({ linkKind: 'curve' }).ok, false);
});

test('patch takes only what is sent', () => {
  assert.deepEqual(validateBuildInput({ subtitle: ' lvl 3 ' }, { partial: true }).value, { subtitle: 'lvl 3' });
  for (const body of [{}, { name: '' }, { name: null }, { data: null }, [], null, { user_id: 2 }]) {
    assert.equal(validateBuildInput(body, { partial: true }).ok, false, JSON.stringify(body));
  }
});

test('invalid input is refused', () => {
  const bad = {
    'no name': () => validateBuildInput({}),
    'long name': () => validateBuildInput({ name: 'x'.repeat(LIMITS.name + 1) }),
    'NUL in name': () => validateBuildInput({ name: 'a\u0000b' }),
    'lone surrogate': () => validateBuildInput({ name: 'a\ud800' }),
    'old version': () => check({ version: 2, sections: [] }),
    'sections not a list': () => check({ version: 3, sections: {} }),
    'unknown type': () => changed((d, s) => { s.type = 'items'; }),
    width: () => changed((d, s) => { s.width = 'third'; }),
    'duplicate section id': () => changed((d) => { d.sections[1].id = 'sec1'; }),
    'reserved id': () => changed((d, s) => { s.stats[0].id = '__proto__'; }),
    'string base': () => changed((d, s) => { s.stats[0].base = '1'; }),
    'infinite base': () => changed((d, s) => { s.stats[0].base = Infinity; }),
    columns: () => changed((d, a, e) => { e.columns = 13; }),
    'note id': () => changed((d) => { d.noteId = '9'; }),
    'slot outside grid': () => changed((d, a, e) => { e.slots[0].col = 6; }),
    'shared cell': () => changed((d, a, e) => { e.slots[1].col = 0; }),
    'slot without type': () => changed((d, a, e) => { e.slots[0].type = ' '; }),
    'rank over max': () => changed((d, a, e, s) => { s.nodes[1].rank = 2; }),
    'rank over 99': () => changed((d, a, e, s) => { s.nodes[0].rank = 100; }),
    'note skill with modifiers': () => changed((d, a, e, s) => { s.nodes[0].mods = []; }),
    'own skill without modifiers': () => changed((d, a, e, s) => { s.nodes[1].mods = null; }),
    'negative position': () => changed((d, a, e, s) => { s.nodes[0].x = -1; }),
    'link to itself': () => changed((d, a, e, s) => { s.links[0].to = 'n1'; }),
    'link to nothing': () => changed((d, a, e, s) => { s.links[0].to = 'n9'; }),
    'link kind': () => changed((d, a, e, s) => { s.links[0].kind = 'curve'; }),
    'two links for a pair': () => changed((d, a, e, s) => { s.links[1] = { id: 'l2', from: 'n2', to: 'n1', kind: 'line' }; }),
    'no links list': () => changed((d, a, e, s) => { delete s.links; }),
    'bad modifier': () => changed((d, a, e, s) => { s.nodes[1].mods = [{ stat: '', value: 1 }]; }),
    'too many sections': () => check({ version: 3, sections: Array.from({ length: LIMITS.sections + 1 },
      (_, i) => ({ id: `a${i}`, type: 'attributes', width: 'full', stats: [] })) }),
  };
  for (const [what, run] of Object.entries(bad)) assert.equal(run().ok, false, what);
});

test('the serialised size is limited', () => {
  const nodes = Array.from({ length: LIMITS.nodes }, (_, i) => ({
    id: `n${i}`, name: 'é'.repeat(LIMITS.nodeName), x: 0, y: 0, rank: 0, max: 1,
    mods: Array.from({ length: LIMITS.mods }, () => ({ stat: 'é'.repeat(LIMITS.statName), value: 1, unit: '' })),
  }));
  const v = check({ version: 3, sections: [{ id: 'a', type: 'skills', width: 'full', pointCap: 0, nodes, links: [] }] });
  assert.equal(v.ok, false);
  assert.match(v.message, /too large/);
});

const build = { id: 7, name: 'Frost *Sorcerer*', subtitle: 'level 24', data: data() };

test('markdown tables show only what the build uses, with names escaped', () => {
  const md = buildToMarkdown(build, notes());
  assert.match(md, /^\*\*Frost \\\*Sorcerer\\\*\*\* · level 24$/m);
  assert.match(md, /^\| Int \| 55 \| 45 \| \+8 \| \+2 \|$/m);
  assert.match(md, /^\| Crit % \| 12% \| 12% \| – \| – \|$/m);
  assert.match(md, /^\| Luck \(missing\) \| 0 \| – \| – \| – \|$/m);
  assert.match(md, /^\| Head \| Frost Crown \| Int \+8, glows \| boss \\\| drop rare \|$/m);
  assert.match(md, /^\| Ring \| – \| – \|  \|$/m);
  assert.match(md, /^\| Ring \| Lost \\\| Ring \(missing\) \| – \|  \|$/m);
  assert.match(md, /^Points: 3 \/ 5$/m);
  assert.match(md, /^\| Focus \| 2 \/ 3 \| Int \+1 \| – \| Calm \\\| clear\. \|$/m);
  assert.match(md, /^\| Nova \| 0 \/ 1 \| Int \+1 \| Focus \|  \|$/m);
  assert.match(md, /^\| Gone \(missing\) \| 1 \/ \? \| – \| – \|  \|$/m);
  assert.match(md, /^Connected: Nova – Gone$/m);
  assert.doesNotMatch(md, /Spare Hat|Unworn Ring|Unused/, 'the rest of the note is not shared');
});

test('without the data note, what came from it is marked missing', () => {
  const md = buildToMarkdown(build);
  assert.match(md, /^\| Head \| Frost Crown \(missing\) \| – \|  \|$/m);
  assert.match(md, /^\| Int \(missing\) \| 0 \| – \| – \| – \|$/m);
  assert.match(md, /^\| Focus \(missing\) \| 2 \/ \? \|/m);
  assert.doesNotMatch(md, /Int \+8|Calm/);
});

// The sample with its first skill turned into a slot.
const slotted = (patch = {}) => {
  const d = data();
  Object.assign(d.sections[2].nodes[0], { slot: true, ...patch });
  return d;
};

test('a skill slot is validated; definitions beside the data are not kept', () => {
  const ok = check(slotted({ name: '' }));
  assert.equal(ok.ok, true, ok.message);
  assert.deepEqual(ok.value.data, slotted({ name: '' }));
  assert.equal('skills' in check({ ...slotted(), skills: [{ name: 'Secret Move', max: 2, mods: [] }] }).value.data, false);
  assert.equal('slot' in check(slotted({ slot: false })).value.data.sections[2].nodes[0], false);
  for (const bad of [slotted({ slot: 'yes' }), slotted({ max: 1, mods: [] }), slotted({ name: null }), slotted({ slot: false, name: '' })]) {
    assert.equal(check(bad).ok, false, JSON.stringify(bad.sections[2].nodes[0]));
  }
});

test('shared markdown shows the picked skill of a slot, from the note only', () => {
  const md = (d) => buildToMarkdown({ name: 'x', data: d }, notes());
  const picked = md(slotted());
  assert.match(picked, /^\| Focus \| 2 \/ 3 \| Int \+1 \| \u2013 \| Calm \\\| clear\. \|$/m);
  assert.doesNotMatch(picked, /Unused Skill/);
  assert.match(md(slotted({ name: '' })), /^\| Empty slot \| 0 \/ \u2013 \| \u2013 \| \u2013 \|  \|$/m);
  // A row that still carries its own definition gets nothing from it.
  const old = { ...slotted({ name: 'Secret Move' }), skills: [{ name: 'Secret Move', max: 2, mods: [] }] };
  assert.match(md(old), /^\| Secret Move \(missing\) \| 2 \/ \? \|/m);
});

test('the grid\u2019s row count is optional and bounded by its slots', () => {
  const sized = (rows) => { const d = data(); d.sections[1].rows = rows; return d; };
  const ok = check(sized(6));
  assert.equal(ok.value.data.sections[1].rows, 6, ok.message);
  assert.equal('rows' in check(data()).value.data.sections[1], false);
  for (const rows of [0, 51, 1.5, 'x']) assert.equal(check(sized(rows)).ok, false, String(rows));
  const low = sized(1);
  low.sections[1].slots[0].row = 1;
  assert.equal(check(low).ok, false);
});

test('a skill\u2019s fill can be a colour, an element or none', () => {
  const filled = (fill) => { const d = data(); d.sections[2].nodes[0].fill = fill; return check(d); };
  for (const fill of ['ice', 'blue', 'none']) assert.equal(filled(fill).value.data.sections[2].nodes[0].fill, fill);
  assert.equal(filled('url(x)').ok, false);
});

test('old and broken rows do not throw', () => {
  for (const d of [null, {}, { sections: [null, { type: 'skills' }] }, { version: 2, sections: [{ type: 'equipment', noteId: 9 }] },
    { version: 1, stats: [{ id: 's1', name: 'Int', base: 1 }], slots: [{ id: 'sl1', name: 'Head' }] }]) {
    assert.doesNotThrow(() => buildToMarkdown({ name: 'x', data: d }), JSON.stringify(d));
  }
});

test('build blocks are replaced only for builds that were looked up', () => {
  const note = 'Plan:\n```build\nid: 7\n```\ntext\n\n```build\n999\n```\n';
  assert.deepEqual(embeddedBuildIds(note), [7, 999]);
  const out = expandBuildBlocks(note, new Map([[7, build]]), notes());
  assert.doesNotMatch(out, /id: 7/);
  assert.match(out, /^Plan:\n\n\*\*Frost/);
  assert.match(out, /Gone\n\ntext/);
  assert.ok(out.endsWith('```build\n999\n```\n'), 'the other block is untouched');
});

test('blocks in quotes and lists keep their place', () => {
  const builds = new Map([[7, build]]);
  const quoted = expandBuildBlocks('> ```build\n> id: 7\n> ```', builds);
  assert.ok(quoted.split('\n').every((l) => l.startsWith('>')), quoted);
  const listed = expandBuildBlocks('- ```build\n  id: 7\n  ```', builds).split('\n');
  assert.match(listed[0], /^- \*\*Frost/);
  assert.ok(listed.slice(1).every((l) => l === '' || l.startsWith('  ')));
});

test('examples inside other fences, inline code and unclosed fences', () => {
  const example = '````md\n```build\nid: 7\n```\n````';
  assert.deepEqual(embeddedBuildIds(example), []);
  assert.deepEqual(embeddedBuildIds('~~~\n```build\nid: 7\n```\n~~~'), []);
  assert.deepEqual(embeddedBuildIds('``` not`a fence\n```build\nid: 7\n```'), [7]);
  assert.deepEqual(embeddedBuildIds('```build\nid: 7'), [7]);
  assert.deepEqual(embeddedBuildIds('```builder\nid: 7\n```\n```build\nid: 9999999999\n```'), []);
  assert.deepEqual(embeddedBuildIds('```build\r\nid: 7\r\n```\r\n'), [7]);
});

test('the length limit counts characters, not UTF-16 units', () => {
  assert.equal(validateBuildInput({ name: '😀'.repeat(LIMITS.name) }).ok, true);
  assert.equal(validateBuildInput({ name: '😀'.repeat(LIMITS.name + 1) }).ok, false);
  assert.match(validateBuildInput({ name: 'x'.repeat(5_000_000) }).message, /at most 80/);
});

// A shared raw note is parsed on the server's only thread, so nothing may be
// worse than linear. Each of these took seconds (or far longer) before.
const fast = (what, run) => {
  const start = performance.now();
  run();
  const ms = performance.now() - start;
  assert.ok(ms < 1000, `${what} took ${Math.round(ms)} ms`);
};

test('hostile item notes and modifiers parse quickly', () => {
  const items = `## Ring\n${Array.from({ length: 50_000 }, (_, i) => `- Item ${i}: Int +1`).join('\n')}`;
  fast('50k items', () => assert.equal(parseBuildNote(items).types.get('ring').items.length, 50_000));
  const lines = (part, line) => `# ${part}\n${Array.from({ length: 50_000 }, (_, i) => line(i)).join('\n')}`;
  fast('50k attributes', () => assert.equal(parseBuildNote(lines('Attributes', (i) => `- A${i}: 1`)).attributes.size, 50_000));
  fast('50k skills', () => assert.equal(parseBuildNote(lines('Skills', (i) => `- S${i} (max 3): Int +1`)).skills.size, 50_000));
  const gap = ' '.repeat(100_000);
  const bullet = (text) => `## Ring\n- x ${text}`;
  const notes = {
    'unclosed images': bullet('!['.repeat(100_000)),
    'unclosed image urls': bullet('![](a'.repeat(50_000)),
    'unclosed brackets': bullet('['.repeat(200_000)),
    'unclosed link urls': bullet('[a](b'.repeat(50_000)),
    'unclosed icons': bullet(':icon['.repeat(50_000)),
    'unclosed emphasis': bullet('*a '.repeat(50_000)),
    'image then spaces': bullet(`![](a${gap}b`),
    'heading spaces': `## a${gap}b`,
    'heading line separator': `## ${gap}x\u2028`,
    'bullet spaces': bullet(`a${gap}b`),
    'bullet line separator': `## Ring\n-${gap}x\u2028`,
    'note lines': `## Ring\n- x\n${`  ${'!['.repeat(50)}\n`.repeat(2000)}`,
  };
  for (const [what, note] of Object.entries(notes)) fast(what, () => parseBuildNote(note));
  for (const [what, line] of Object.entries({
    'attribute spaces': `- a: 1${gap}b`, 'attribute digits': `- a: ${'1'.repeat(100_000)}x`,
    'skill max spaces': `- a${gap}(max${gap}1)b`, 'skill open maxes': `- ${'(max '.repeat(30_000)}`,
  })) {
    fast(what, () => parseBuildNote(`# Attributes\n${line}\n# Skills\n${line}`));
  }
  const mods = { spaces: `a${gap}b`, digits: `a ${'1'.repeat(100_000)}x`, pairs: 'a 1 '.repeat(50_000),
    signs: `+1${gap}`, many: 'Int +1, '.repeat(50_000) };
  for (const [what, text] of Object.entries(mods)) fast(`modifiers: ${what}`, () => parseModifiers(text));
  fast('nameKey spaces', () => assert.equal(nameKey(`A${gap}B${gap}%`), 'a b %'));
});

test('a large item note and a note full of build blocks expand quickly', () => {
  const catalog = parseBuildNote(`## Ring\n${Array.from({ length: 20_000 }, (_, i) => `- Item ${i}: Int +1`).join('\n')}`);
  const slots = Array.from({ length: 100 }, (_, i) => ({ id: `sl${i}`, type: 'Ring', col: i % 6, row: Math.floor(i / 6), item: 'Item 19999' }));
  const big = { id: 7, name: 'x', data: { version: 3, noteId: 1, sections: [{ id: 'e', type: 'equipment', slots }] } };
  const note = '```build\nid: 7\n```\n'.repeat(5000);
  let out;
  fast('expand', () => { out = expandBuildBlocks(note, new Map([[7, big]]), new Map([[1, { status: 'ok', catalog }]])); });
  assert.equal(out.match(/^\*\*x\*\*$/gm).length, MAX_EXPANDED);
  assert.equal(out.match(/^id: 7$/gm).length, 5000 - MAX_EXPANDED, 'the rest stay as written');
  for (const line of [' '.repeat(100_000), '> '.repeat(50_000), '`'.repeat(100_000), `- ${' '.repeat(100_000)}x`]) {
    fast('fence scan', () => embeddedBuildIds(line));
  }
});

test('stat columns are optional, up to four, and one is not stored', () => {
  const columns = (value) => changed((d, attributes) => { attributes.columns = value; });
  for (const ok of [2, 3, 4]) assert.equal(columns(ok).value.data.sections[0].columns, ok);
  for (const none of [undefined, null, 1]) assert.equal('columns' in columns(none).value.data.sections[0], false);
  for (const bad of [0, 5, -1, 2.5, '2', [2], {}]) assert.equal(columns(bad).ok, false, JSON.stringify(bad));
  assert.equal(normalizeData(columns(3).value.data).sections[0].columns, 3);
});
