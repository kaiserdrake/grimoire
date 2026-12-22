import test from 'node:test';
import assert from 'node:assert/strict';
import { createNoteSession } from '../src/utils/noteSession.mjs';
import { loadGameFiles, loadMapData, prepareNoteRead } from '../src/utils/gameFiles.mjs';
import { rehypePreviewSource, replacePreviewRange, tableRowInsertion, tableColumnInsertion } from '../src/utils/noteEdits.mjs';
import { derivePlaythroughStatus, sessionDays, ptSummaryLine } from '../src/utils/sessions.mjs';

test('session status breaks ties by creation time without reordering rows', () => {
  const sessions = [
    { start_date: '2025-02-01', end_date: '2025-02-03', created_at: '2025-02-02', status: 'playing' },
    { start_date: '2025-02-01', end_date: '2025-02-04', created_at: '2025-02-03', status: 'completed' },
  ];
  assert.equal(derivePlaythroughStatus(sessions, 'pend'), 'completed');
  assert.equal(sessions[0].status, 'playing');
  assert.equal(ptSummaryLine({ sessions }), '2 sessions · 5d');
  assert.equal(sessionDays({ start_date: '2025-03-01', end_date: '2025-02-01' }), 0);
  assert.equal(derivePlaythroughStatus([], 'pend'), 'pend');
  assert.equal(ptSummaryLine({}), '');
});

test('typing coalesces preview notifications while the save queue sees every edit', async () => {
  const session = createNoteSession({});
  session.select(1, 2, 'old');
  const first = session.preview();
  session.edit(2, 'a', true);
  session.edit(2, 'ab', true);
  assert.equal(session.preview(), first);
  assert.equal(session.current().content, 'ab');
  await new Promise(resolve => {
    const unsubscribe = session.subscribe(() => {
      unsubscribe();
      resolve();
    });
  });
  assert.equal(session.preview().content, 'ab');
  session.edit(2, 'abc', true);
  const writes = [];
  await session.flush(async (id, text) => writes.push([id, text]));
  assert.deepEqual(writes, [[2, 'abc']]);
  assert.equal(session.preview().saved, 'abc');
  session.edit(2, 'abcd', true);
  session.select(1, 3, 'new');
  assert.equal(session.preview().content, 'new');
});

test('old preview offsets cannot write into identical tokens or empty ranges', () => {
  const original = '[ ] [ ]';
  assert.equal(replacePreviewRange(original, original, 0, 3, '[x]'), '[x] [ ]');
  assert.equal(replacePreviewRange(original, original, 7, 7, '!'), '[ ] [ ]!');
  assert.equal(replacePreviewRange(original, original, 0, 3, '-', '[x]'), null);
  for (const end of [0, 3]) {
    assert.equal(replacePreviewRange('[ ] ' + original, original, 0, end, '[x]'), null);
  }
});

test('table indexing is local to a render, nested tables count and frontmatter does not', () => {
  const transform = rehypePreviewSource();
  const meta = { tagName: 'table', properties: { className: ['note-frontmatter-table'] } };
  const table = { tagName: 'table' };
  const nested = { tagName: 'table' };
  const tier = { tagName: 'pre' };
  const tree = { children: [meta, table, { children: [nested] }, tier] };
  for (const value of ['one', 'two']) {
    transform(tree, { value });
    assert.equal(meta.data, undefined);
    assert.equal(table.data.tableIndex, 1);
    assert.deepEqual(nested.data, { source: value, tableIndex: 2 });
    assert.equal(tier.data.source, value);
  }
});

test('table insertions preserve escaped pipes and seed controls', () => {
  const table = '| A :check | B :prio |\n| --- | --- |\n| x\\|y | - |';
  const row = tableRowInsertion(table, 2);
  assert.equal(row.insertAt, table.length);
  assert.equal(row.insert, '\n| [ ] | - |');
  const column = tableColumnInsertion(table, 2, 0, 'check');
  assert.ok(column.replacement.endsWith('| x\\|y | [ ] | - |'));
  assert.equal(column.replacement.slice(...column.select), 'Done');
  assert.equal(tableRowInsertion('ordinary line', 0), null);
});

test('route list overlaps discovery and is only fetched once', async () => {
  let finish;
  const api = { playthroughs: { list: () => new Promise(resolve => { finish = resolve; }) } };
  const calls = [];
  const result = loadGameFiles(api, 3, '4', async id => {
    calls.push(String(id));
    return [Number(id)];
  });
  assert.deepEqual(calls, ['4']);
  finish([{ id: 4 }, { id: 5 }]);
  assert.deepEqual((await result).byPt, { 4: [4], 5: [5] });
  assert.deepEqual(calls, ['4', '5']);
});

test('prefetch never replaces a pending write or a newer save of the same file', async () => {
  const session = createNoteSession({});
  session.select(1, 2, 'old');
  let calls = 0;
  const get = async () => ({ content: ++calls === 1 ? 'old' : 'new' });
  const read = prepareNoteRead(session, 2, get);
  assert.equal(calls, 1);
  session.edit(2, 'new', true);
  assert.equal(prepareNoteRead(session, 2, get), get);
  await session.flush(async () => true);
  await session.open(1, 2, read, async () => true);
  assert.equal(session.current().content, 'new');
  assert.equal(calls, 2);
});

test('map bootstrap starts independent reads together and keeps empty maps in the pin cache', async () => {
  const calls = [];
  const record = (name, result) => async () => {
    calls.push(name);
    return result;
  };
  const api = {
    games: { get: record('game', {}) },
    playthroughs: { list: record('pts', [{ id: 1 }]) },
    maps: { list: record('maps', [{ id: 2 }, { id: 3 }]) },
    mapCategories: { list: record('types', []) },
    pins: { listForGame: record('pins', [{ id: 4, map_id: 2 }]) },
  };
  const loading = loadMapData(api, 5, '1');
  assert.deepEqual(calls.sort(), ['game', 'maps', 'pins', 'pts', 'types']);
  const data = await loading;
  assert.deepEqual(data.pinsObj, { 2: [{ id: 4, map_id: 2 }], 3: [] });
  assert.deepEqual(data.categories, []);
});

test('failed categories are distinct from empty categories and only a 404 falls back to per-map reads', async () => {
  const api = {
    games: { get: async () => ({}) },
    playthroughs: { list: async () => [{ id: 1 }] },
    maps: { list: async () => [{ id: 2 }] },
    mapCategories: { list: async () => { throw new Error('unavailable'); } },
    pins: {
      listForGame: async () => { throw Object.assign(new Error(), { status: 404 }); },
      list: async id => [{ map_id: id }],
    },
  };
  const data = await loadMapData(api, 5, '1');
  assert.equal(data.categories, null);
  assert.deepEqual(data.pinsObj, { 2: [{ map_id: 2 }] });
  api.pins.listForGame = async () => { throw new Error('unavailable'); };
  await assert.rejects(loadMapData(api, 5, '1'), /unavailable/);
});
