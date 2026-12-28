import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROW_LIMIT, addRecent, chipStats, facets, pickerRows, readRecent, recentKey, searchEntries,
} from '../src/utils/catalogSearch.mjs';

const mod = (stat, unit = '') => ({ stat, value: 1, unit });
const skills = [
  { name: 'Frost Bolt', group: 'Ice Magic', fill: 'ice', mods: [mod('Cold damage', '%')] },
  { name: 'Shatter', group: 'Ice Magic', fill: 'ice', mods: [mod('Crit', '%')] },
  { name: 'Cinder', group: 'Flame', fill: 'fire', mods: [mod('Might')] },
  { name: 'Guard', mods: [] },
];
const names = (list) => list.map((e) => e.name);
const CRIT = { name: 'Crit %', suffix: '%' };

test('every word must match the name, group, colour or a modified stat', () => {
  const find = (query) => names(searchEntries(skills, { query }));
  assert.deepEqual(find(''), names(skills));
  assert.deepEqual(find('ice crit'), ['Shatter']);
  assert.deepEqual(find('  FROST   bolt '), ['Frost Bolt']);
  assert.deepEqual(find('magic cold'), ['Frost Bolt']);
  assert.deepEqual(find('fire might'), ['Cinder']);
  assert.deepEqual(find('ice might'), []);
});

test('filters combine with the search; a stat filter counts as totals do', () => {
  assert.deepEqual(names(searchEntries(skills, { group: 'ice magic', query: 'bolt' })), ['Frost Bolt']);
  assert.deepEqual(names(searchEntries(skills, { fill: 'fire' })), ['Cinder']);
  assert.deepEqual(names(searchEntries(skills, { stat: CRIT })), ['Shatter']);
  assert.deepEqual(facets(skills, ['Flame', 'Empty', 'Ice Magic'], [CRIT, { name: 'Luck', suffix: '' }]),
    { groups: ['Flame', 'Ice Magic'], fills: ['fire', 'ice'], stats: [CRIT] });
  const build = new Map([['crit %', CRIT]]);
  const listed = new Map([['might', { name: 'Might' }], ['crit %', { name: 'crit %' }]]);
  assert.deepEqual(names(chipStats(build, listed)), ['Might', 'Crit %']);
  assert.deepEqual(names(chipStats(build)), ['Crit %']);
});

test('unfiltered rows start with the current pick, then recent ones, then the rest', () => {
  const shown = (options) => pickerRows(skills, options).sections.map((s) => [s.label, names(s.rows)]);
  assert.deepEqual(shown({ current: 'guard', recent: ['Cinder', 'Guard', 'Gone', 'cinder'] }),
    [['Current', ['Guard']], ['Recent', ['Cinder']], ['All (4)', ['Frost Bolt', 'Shatter']]]);
  assert.deepEqual(shown({ current: 'Guard', recent: ['Cinder'], query: 'ice' }), [['Matches (2)', ['Frost Bolt', 'Shatter']]]);
  assert.deepEqual(shown({ recent: ['Cinder'], fill: 'fire' }), [['Matches (1)', ['Cinder']]]);
  assert.deepEqual(shown({ query: 'nothing' }), []);
});

test('only so many rows are rendered, the current one always among them', () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ name: `Skill ${i}`, mods: [] }));
  const view = pickerRows(many, { current: 'Skill 250' });
  assert.deepEqual([view.rows.length, view.rows[0].name, view.total, view.hidden], [ROW_LIMIT, 'Skill 250', 300, 200]);
  const narrowed = pickerRows(many, { query: 'skill 29' });
  assert.deepEqual([narrowed.total, narrowed.hidden], [13, 0]); // 29, 129, 229 and 290 to 299
});

test('recent picks are the last five of each list, and storage may be broken', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const key = recentKey(1, 2, 'skills');
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'B', '']) addRecent(key, name, storage);
  assert.deepEqual(readRecent(key, storage), ['B', 'f', 'e', 'd', 'c']);
  assert.deepEqual(readRecent(recentKey(1, 3, 'skills'), storage), []);
  data.set(key, '{"not":"a list"}');
  assert.deepEqual(readRecent(key, storage), []);
  const broken = { getItem: () => { throw new Error('off'); }, setItem: () => { throw new Error('full'); } };
  assert.doesNotThrow(() => addRecent(key, 'a', broken));
  assert.deepEqual(readRecent(key, broken), []);
});
