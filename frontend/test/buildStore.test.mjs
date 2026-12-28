import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBuildStore } from '../src/utils/buildStore.mjs';

const row = (patch = {}) => ({ id: 7, name: 'A', data: { n: 0 }, ...patch });
const tick = () => new Promise((resolve) => setImmediate(resolve));

// An API whose saves finish when the test says so.
function fakeApi() {
  const saves = [];
  return {
    saves,
    server: row(),
    async get() { return this.server; },
    update(gameId, buildId, patch, options) {
      return new Promise((resolve, reject) => {
        saves.push({
          patch,
          options,
          ok: () => { this.server = { ...this.server, ...patch }; resolve(this.server); },
          fail: (status, message = 'nope') => reject(Object.assign(new Error(message), { status })),
        });
      });
    },
  };
}

const loaded = async () => {
  const api = fakeApi();
  const store = createBuildStore({ api, delay: 10_000 });
  await store.load(1, 7);
  return { api, store };
};

test('edits show at once and are saved together', async () => {
  const { api, store } = await loaded();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.update(1, 7, { name: 'B' });
  store.update(1, 7, { data: (d) => ({ n: d.n + 1 }) });
  assert.equal(store.get(1, 7).build.name, 'B');
  assert.equal(store.get(1, 7).build.data.n, 1);
  assert.equal(api.saves.length, 0, 'waits for the pause');
  assert.equal(calls, 2);
  const done = store.flush(1, 7);
  await tick();
  assert.deepEqual(api.saves[0].patch, { name: 'B', data: { n: 1 } });
  api.saves[0].ok();
  await done;
  assert.equal(store.get(1, 7).saved, true);
  assert.equal(store.get(1, 7).dirty, false);
});

test('one save at a time; edits made meanwhile stay and follow', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  const first = store.flush(1, 7);
  await tick();
  store.update(1, 7, { name: 'C' });
  const second = store.flush(1, 7);
  await tick();
  assert.equal(api.saves.length, 1, 'the second waits for the first');
  api.saves[0].ok();
  await first;
  assert.equal(store.get(1, 7).build.name, 'C', "the server's older answer does not undo it");
  await tick();
  assert.deepEqual(api.saves[1].patch, { name: 'C' });
  api.saves[1].ok();
  await second;
  assert.equal(api.server.name, 'C');
});

test('a failed save keeps the edit and can be retried', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  const first = store.flush(1, 7);
  await tick();
  api.saves[0].fail(500, 'Server error.');
  await first;
  assert.equal(store.get(1, 7).saveError, 'Server error.');
  assert.equal(store.get(1, 7).build.name, 'B');
  await store.load(1, 7); // a refresh must not overwrite the unsaved edit
  assert.equal(store.get(1, 7).build.name, 'B');
  const retry = store.flush(1, 7);
  await tick();
  api.saves[1].ok();
  await retry;
  assert.equal(api.server.name, 'B');
  assert.equal(store.get(1, 7).saveError, null);
});

test('a build deleted elsewhere turns up missing, on save and on load', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  const save = store.flush(1, 7);
  await tick();
  api.saves[0].fail(404);
  await save;
  assert.equal(store.get(1, 7).status, 'missing');

  const gone = createBuildStore({ api: { get: async () => { throw Object.assign(new Error('x'), { status: 404 }); } } });
  await gone.load(1, 7);
  assert.equal(gone.get(1, 7).status, 'missing');
  const broken = createBuildStore({ api: { get: async () => { throw new Error('offline'); } } });
  await broken.load(1, 7);
  assert.equal(broken.get(1, 7).status, 'error');
});

test('a slow load does not undo a newer edit', async () => {
  let answer;
  const api = { get: () => new Promise((resolve) => { answer = resolve; }) };
  const store = createBuildStore({ api, delay: 10_000 });
  store.prime(1, row());
  const loading = store.load(1, 7);
  await tick();
  store.update(1, 7, { name: 'B' });
  answer(row());
  await loading;
  assert.equal(store.get(1, 7).build.name, 'B');
  store.drop(1, 7);
});

test('drop cancels the pending save; another user sees nothing cached', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  store.drop(1, 7);
  await store.flush(1, 7);
  await store.flushAll();
  assert.equal(api.saves.length, 0);
  assert.equal(store.get(1, 7).status, 'missing');

  store.setOwner(1);
  store.prime(1, row());
  store.setOwner(2);
  assert.equal(store.get(1, 7).build, null);
});

test('an edit that changes nothing is not saved', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { data: (d) => d });
  await store.flush(1, 7);
  assert.equal(api.saves.length, 0);
});

test('signing out cancels the waiting save; nothing is sent for the next user', async () => {
  const api = fakeApi();
  const store = createBuildStore({ api, delay: 5 });
  store.setOwner(1);
  await store.load(1, 7);
  store.update(1, 7, { name: 'B' });
  store.setOwner(null);
  assert.equal(store.get(1, 7).build, null);
  store.setOwner(2);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await store.flushAll();
  await store.flush(1, 7);
  assert.equal(api.saves.length, 0);
});

test('an edit queued behind a save, or not yet sent, is dropped on sign-out', async () => {
  const { api, store } = await loaded();
  store.setOwner(1);
  await store.load(1, 7);
  store.update(1, 7, { name: 'B' });
  const first = store.flush(1, 7);
  await tick();
  store.update(1, 7, { name: 'C' });
  const queued = store.flush(1, 7);
  store.setOwner(null);
  api.saves[0].ok();
  await first;
  await queued;
  await tick();
  assert.equal(api.saves.length, 1, 'only the one already sent');

  store.setOwner(1);
  await store.load(1, 7);
  store.update(1, 7, { name: 'D' });
  const unsent = store.flush(1, 7); // the request itself starts a microtask later
  store.setOwner(null);
  await unsent;
  assert.equal(api.saves.length, 1);
});

test('what was cached while signed out does not reach the next user', () => {
  const store = createBuildStore({ api: fakeApi() });
  store.setOwner(1);
  store.setOwner(null);
  store.prime(1, row()); // e.g. a create that finished after sign-out
  store.setOwner(2);
  assert.equal(store.get(1, 7).build, null);
});

test('flushAll waits for a save that is already on its way', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  store.flush(1, 7);
  await tick();
  let done = false;
  const all = store.flushAll().then(() => { done = true; });
  await tick();
  assert.equal(done, false);
  api.saves[0].ok();
  await all;
  assert.equal(api.saves.length, 1);
});

test('a closing page sends everything unsaved at once, not behind a normal save', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  store.flush(1, 7);
  await tick();
  store.update(1, 7, { data: { n: 1 } });
  store.flushAll({ keepalive: true }); // visibilitychange
  store.flushAll({ keepalive: true }); // pagehide
  await tick();
  assert.equal(api.saves.length, 2, 'sent without waiting, and only once');
  assert.deepEqual(api.saves[1].patch, { name: 'B', data: { n: 1 } });
  assert.deepEqual(api.saves[1].options, { keepalive: true });
  // The page stayed: the older answer arrives first and changes nothing.
  api.saves[0].ok();
  await tick();
  assert.equal(store.get(1, 7).saving, true);
  assert.equal(store.get(1, 7).build.data.n, 1);
  api.saves[1].ok();
  await tick();
  assert.equal(store.get(1, 7).saved, true);
  assert.equal(api.saves.length, 2);
});

test('a normal save with nothing queued behind it is resent when the page closes', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  store.flush(1, 7);
  await tick();
  store.flushAll({ keepalive: true });
  await tick();
  assert.deepEqual(api.saves.map((s) => [s.patch.name, !!s.options.keepalive]), [['B', false], ['B', true]]);
});

test('if the overtaken save is answered last, the newer values are sent again', async () => {
  const { api, store } = await loaded();
  store.update(1, 7, { name: 'B' });
  store.flush(1, 7);
  await tick();
  store.update(1, 7, { name: 'C' });
  store.flush(1, 7, { keepalive: true });
  await tick();
  api.saves[1].ok();
  await tick();
  api.saves[0].ok(); // the server now holds "B"
  await tick();
  await tick();
  assert.equal(api.saves.length, 3);
  assert.deepEqual(api.saves[2].patch, { name: 'C' });
  assert.equal(store.get(1, 7).build.name, 'C');
});

test('saves are counted once everything edited has reached the server', async () => {
  const gates = [];
  const api = {
    get: async () => ({ id: 7, name: 'A', data: {} }),
    update: (g, id, patch) => new Promise((done, fail) => gates.push({ ok: () => done({ id, name: 'A', data: {}, ...patch }), fail })),
  };
  const store = createBuildStore({ api, delay: 0 });
  await store.load(1, 7);
  const tick = () => new Promise((r) => setTimeout(r, 5));
  assert.equal(store.get(1, 7).saves, undefined);
  store.update(1, 7, { name: 'B' });
  await tick();
  store.update(1, 7, { name: 'C' }); // typed while the first save is under way
  gates[0].ok();
  await tick();
  assert.equal(store.get(1, 7).saves, 0);
  gates[1].ok();
  await tick();
  assert.equal(store.get(1, 7).saves, 1);
  store.update(1, 7, { name: 'D' });
  await tick();
  gates[2].fail(new Error('offline'));
  await tick();
  assert.equal(store.get(1, 7).saves, 1);
});
