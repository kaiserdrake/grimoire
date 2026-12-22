import test from 'node:test';
import assert from 'node:assert/strict';
import { createNoteSession } from '../src/utils/noteSession.mjs';

function session() {
  const notes = createNoteSession({}, () => {});
  notes.select(1, 10, 'original');
  return notes;
}

test('manual and lifecycle flushes join a write and serialize a revert', async () => {
  const notes = session();
  const writes = [];
  let finish;
  const write = (id, text) => {
    writes.push([id, text]);
    return new Promise(resolve => { finish = resolve; });
  };
  notes.edit(10, 'preview');
  const saving = notes.flush(write);
  notes.edit(10, 'original');
  assert.equal(notes.flush(write), saving);
  assert.deepEqual(writes, [[10, 'preview']]);
  finish(true);
  await Promise.resolve();
  assert.deepEqual(writes, [[10, 'preview'], [10, 'original']]);
  finish(true);
  assert.equal(await saving, true);
  assert.equal(notes.current().saved, 'original');
});

test('failed switch preserves the draft for retry and skips the GET', async () => {
  const notes = session();
  notes.edit(10, 'draft');
  assert.equal(await notes.open(2, 20, assert.fail, async () => false), false);
  assert.equal(notes.current().activeFileId, 10);
  assert.equal(notes.current().content, 'draft');
  assert.equal(notes.current().saved, 'original');
  assert.equal(notes.current().saving, false);
  const writes = [];
  await notes.open(2, 20, async () => ({ content: 'new' }), async (...args) => writes.push(args));
  assert.deepEqual(writes, [[10, 'draft']]);
  assert.equal(notes.edit(10, 'late preview'), false);
  assert.equal(notes.current().content, 'new');
});

test('failed GET leaves the original file and text paired', async () => {
  const notes = session();
  const before = notes.current();
  await assert.rejects(notes.open(2, 20, async () => { throw Error('offline'); }), /offline/);
  assert.equal(notes.current(), before);
});

test('only the latest open can replace the editor', async () => {
  const notes = session();
  let finish;
  const first = notes.open(2, 20, () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  await notes.open(3, 30, async () => ({ content: 'latest' }));
  finish({ content: 'stale' });
  assert.equal(await first, false);
  assert.equal(notes.current().activeFileId, 30);
  assert.equal(notes.current().content, 'latest');
});

test('edits during a GET are saved under the previous id before switching', async () => {
  const notes = session();
  const writes = [];
  let finish;
  const opening = notes.open(2, 20, () => new Promise(resolve => { finish = resolve; }), async (...args) => writes.push(args));
  assert.equal(notes.edit(10, 'last edit'), true);
  finish({ content: 'next' });
  assert.equal(await opening, true);
  assert.deepEqual(writes, [[10, 'last edit']]);
});

test('restore joins a pending save without fetching over cached text', async () => {
  const notes = session();
  notes.edit(10, 'cached');
  let finish;
  notes.flush(() => new Promise(resolve => { finish = resolve; }));
  const restore = notes.open(1, 10, assert.fail, assert.fail);
  finish(true);
  assert.equal(await restore, true);
  assert.equal(notes.current().saved, 'cached');
});

test('late save response after deletion cannot mark another file saved', async () => {
  const notes = session();
  notes.edit(10, 'deleted');
  let finish;
  const saving = notes.flush(() => new Promise(resolve => { finish = resolve; }));
  notes.select(1, null);
  await notes.open(1, 20, async () => ({ content: 'next' }));
  finish(true);
  assert.equal(await saving, false);
  assert.equal(notes.current().saved, 'next');
});

test('clean reselect refreshes server text, dirty reselect keeps the draft', async () => {
  const notes = session();
  await notes.open(1, 10, async () => ({ content: 'phone' }), assert.fail);
  assert.equal(notes.current().content, 'phone');
  notes.edit(10, 'draft');
  await notes.open(1, 10, assert.fail, async () => false, assert.fail);
  assert.equal(notes.current().content, 'draft');
});

test('a same-file GET cannot overwrite an edit even after its save completes', async () => {
  const notes = session();
  let finish;
  const refresh = notes.open(1, 10, () => new Promise(resolve => { finish = resolve; }));
  notes.edit(10, 'newer');
  await notes.flush(async () => true);
  finish({ content: 'old' });
  assert.equal(await refresh, false);
  assert.equal(notes.current().content, 'newer');
});

test('missing file is cleared only after backing up the latest draft', async () => {
  const copies = [];
  const notes = createNoteSession({}, () => {}, state => copies.push(state.content));
  notes.select(1, 10, 'old');
  notes.edit(10, 'draft');
  const opening = notes.open(1, 20, async () => ({ content: 'next' }), async () => 'missing');
  notes.edit(10, 'latest draft');
  assert.equal(await opening, true);
  assert.deepEqual(copies, ['latest draft']);
  assert.equal(notes.current().activeFileId, 20);
  notes.edit(20, 'another');
  await notes.flush(async () => 'missing');
  assert.equal(notes.current().activeFileId, null);
  assert.equal(notes.current().saving, false);
});

test('failed backup preserves text until explicit discard', async () => {
  const notes = session();
  notes.edit(10, 'draft');
  assert.equal(await notes.open(1, 20, assert.fail, async () => 'missing', () => false), false);
  assert.equal(notes.current().content, 'draft');
  assert.equal(await notes.open(1, 20, async () => ({ content: 'next' }), async () => false, () => true), true);
  assert.equal(notes.current().content, 'next');
});

test('account change backs up and closes the old session, ignoring late responses', async () => {
  const copies = [];
  let publishes = 0;
  const notes = createNoteSession({ activeFileId: null, content: '', saved: '' },
    () => publishes++, state => copies.push(state.content));
  notes.select(1, 10, 'old');
  notes.edit(10, 'private');
  let finish;
  const saving = notes.flush(() => new Promise(resolve => { finish = resolve; }));
  notes.close();
  const count = publishes;
  finish(true);
  assert.equal(await saving, false);
  assert.equal(publishes, count);
  assert.equal(notes.current().content, '');
  assert.deepEqual(copies, ['private']);
  assert.equal(notes.edit(10, 'late'), false);
});

test('beforeunload warns only while unsaved and pagehide sends latest during a PUT', async () => {
  const notes = session();
  let warnings = 0;
  const event = { preventDefault: () => warnings++ };
  notes.beforeUnload(event);
  notes.pageHide(assert.fail);
  notes.edit(10, 'first');
  notes.beforeUnload(event);
  let finish;
  const saving = notes.flush(() => new Promise(resolve => { finish = resolve; }));
  notes.edit(10, 'original');
  notes.beforeUnload(event);
  const writes = [];
  notes.pageHide((...args) => writes.push(args));
  assert.deepEqual(writes, [[10, 'original']]);
  assert.equal(event.returnValue, true);
  finish(true);
  await Promise.resolve();
  finish(true);
  await saving;
  notes.beforeUnload(event);
  assert.equal(warnings, 2);
});
