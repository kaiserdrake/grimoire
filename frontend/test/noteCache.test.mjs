import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNoteCache } from '../src/utils/noteCache.mjs';

const note = (content) => ({ id: 9, title: 'Items', content, playthrough_id: 3 });
const items = (cache) => cache.get(1, 9).catalog?.types.get('ring')?.items.map((i) => i.name);

test('loads once, follows saves and deletions', async () => {
  let calls = 0;
  const cache = createNoteCache({ get: async () => { calls += 1; return note('## Ring\n- A'); } });
  assert.equal(cache.get(1, 9).status, 'loading');
  await Promise.all([cache.load(1, 9), cache.load(1, 9)]);
  assert.equal(calls, 1);
  assert.deepEqual(items(cache), ['A']);
  cache.saved({ id: 9, title: 'Items', content: '## Ring\n- B' });
  assert.deepEqual(items(cache), ['B']);
  assert.equal(cache.get(1, 9).ptId, 3);
  cache.removed(9);
  assert.equal(cache.get(1, 9).status, 'missing');
});

test('404 is missing; other errors keep what is there', async () => {
  let error = Object.assign(new Error('x'), { status: 404 });
  const cache = createNoteCache({ get: async () => { if (error) throw error; return note('## Ring\n- A'); } });
  await cache.load(1, 9);
  assert.equal(cache.get(1, 9).status, 'missing');
  error = null;
  await cache.load(1, 9);
  error = new Error('offline');
  await cache.load(1, 9);
  assert.deepEqual(items(cache), ['A']);
});

test('a change of user drops everything, including answers on their way', async () => {
  let answer;
  const cache = createNoteCache({ get: () => new Promise((resolve) => { answer = resolve; }) });
  cache.setOwner(1);
  const first = cache.load(1, 9);
  await new Promise((resolve) => setImmediate(resolve));
  cache.setOwner(2);
  answer(note('## Ring\n- Secret'));
  await first;
  assert.equal(cache.get(1, 9).status, 'loading');
});
