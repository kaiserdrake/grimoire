import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNoteLocked, settleNote, writeNote } from '../src/utils/noteWrite.mjs';
import { createNoteSession } from '../src/utils/noteSession.mjs';

// A server holding one note, refusing a save whose `expected` is out of date.
function server(content = 'a') {
  const api = {
    content,
    saves: [],
    get: async () => ({ content: api.content }),
    save: async (id, { content: next, expected }) => {
      if (expected !== undefined && expected !== api.content) throw Object.assign(new Error('changed'), { status: 409 });
      api.content = next;
      api.saves.push(next);
      return { id, content: next };
    },
  };
  return api;
}
const session = (noteId, content) => {
  const s = createNoteSession({ activeFileId: null, activePtId: null, content: '', saved: '', saving: false });
  s.select(3, noteId, content);
  return s;
};
const append = (text) => (content) => ({ content: content + text });
const open = () => false;
const write = (api, extra) => writeNote({ api, noteId: 7, change: append('+x'), locked: open, ...extra });

test('the change is applied to the note as it is now', async () => {
  const api = server('newer');
  assert.deepEqual(await write(api), { content: 'newer+x' });
  assert.equal(api.content, 'newer+x');
});

test('a save in between is kept: read again, apply again', async () => {
  const api = server('a');
  let first = true;
  const { get } = api;
  api.get = async () => {
    const note = await get();
    if (first) { first = false; api.content = 'b'; }
    return note;
  };
  assert.deepEqual(await write(api), { content: 'b+x' });
  api.get = async () => ({ content: 'always stale' });
  assert.match((await write(api)).error, /kept changing/);
  assert.equal(api.content, 'b+x');
});

test('unsaved text in the Notes tab is saved first and is what gets changed', async () => {
  const api = server('a');
  const s = session(7, 'a');
  s.edit(7, 'a typed');
  assert.deepEqual(await write(api, { session: s }), { content: 'a typed+x' });
  assert.deepEqual(api.saves, ['a typed', 'a typed+x']);
  const { content, saved, activePtId } = s.current();
  assert.deepEqual([content, saved, activePtId], ['a typed+x', 'a typed+x', 3]);
  // Nothing left over that could write the old text back.
  await s.flush(() => assert.fail('nothing to save'));
});

test('a clean Notes tab takes the new text; one on another note is left alone', async () => {
  const api = server('a');
  const same = session(7, 'old copy');
  await write(api, { session: same });
  assert.equal(same.current().content, 'a+x');
  const other = session(8, 'theirs');
  other.edit(8, 'theirs typed');
  await write(api, { session: other });
  assert.deepEqual([other.current().content, other.current().saved], ['theirs typed', 'theirs']);
});

test('a draft that would overwrite a newer note stays unsaved, and nothing is written', async () => {
  const api = server('changed elsewhere');
  const s = session(7, 'a');
  s.edit(7, 'a typed');
  assert.match((await write(api, { session: s })).error, /could not be saved/);
  assert.equal(api.content, 'changed elsewhere');
  assert.equal(s.current().content, 'a typed');
  assert.equal(await settleNote({ api, session: s, noteId: 7 }), false);
});

test('a locked note is not written, even if locked while it was read', async () => {
  const api = server('a');
  assert.match((await write(api, { locked: () => true })).error, /locked/);
  let calls = 0;
  assert.match((await write(api, { locked: () => (calls += 1) > 1 })).error, /locked/);
  assert.deepEqual(api.saves, []);
});

test('a refused change saves nothing and hands back the current text', async () => {
  const api = server('a');
  assert.deepEqual(await write(api, { change: () => ({ error: 'no', conflict: true }) }), { error: 'no', conflict: true, content: 'a' });
  assert.deepEqual(api.saves, []);
});

test('the lock is the one the Notes tab stores', () => {
  const storage = { getItem: () => '{"7":true}' };
  assert.deepEqual([isNoteLocked(7, storage), isNoteLocked(8, storage), isNoteLocked(7, { getItem: () => '{' })], [true, false, false]);
});
