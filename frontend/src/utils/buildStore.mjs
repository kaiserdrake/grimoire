// One shared copy of each build, so every ```build embed of it, the full-screen
// editor and the Builds tab show the same thing. Edits apply at once and are
// saved after a short pause, one request at a time per build so an older save
// can't land after a newer one. No React; the API is passed in.
//
// An entry is { status: 'loading' | 'ok' | 'missing' | 'error', build, dirty,
// saving, saved, saveError, saves } and is replaced, never mutated. `saves` counts
// the times everything edited has reached the server.

const IDLE = Object.freeze({ status: 'loading', build: null });

export function createBuildStore({ api, delay = 600 }) {
  const records = new Map(); // key -> record
  const listeners = new Set();
  let owner = null;

  const keyOf = (gameId, buildId) => `${gameId}:${buildId}`;
  const emit = () => listeners.forEach((fn) => fn());

  const record = (gameId, buildId) => {
    const key = keyOf(gameId, buildId);
    if (!records.has(key)) {
      records.set(key, {
        gameId, buildId, entry: IDLE, pending: null, timer: null,
        inFlight: null, loading: null, rev: 0,
        sending: null, keepalive: false, turn: 0, done: 0, // the latest request and the newest one answered
      });
    }
    return records.get(key);
  };
  // A record dropped or replaced (deleted build, other user) ignores late answers.
  const live = (r) => records.get(keyOf(r.gameId, r.buildId)) === r;
  const set = (r, patch) => { r.entry = { ...r.entry, ...patch }; emit(); };

  function load(gameId, buildId) {
    const r = record(gameId, buildId);
    // Unsaved edits are newer than anything the server has.
    if (r.loading || r.pending || r.inFlight) return r.loading ?? Promise.resolve();
    if (r.entry.status !== 'ok') set(r, { status: 'loading' });
    const rev = r.rev;
    r.loading = Promise.resolve()
      .then(() => api.get(gameId, buildId))
      .then((build) => {
        if (live(r) && r.rev === rev) set(r, { status: 'ok', build, saved: false, saveError: null });
      }, (err) => {
        if (!live(r) || r.rev !== rev) return;
        if (err?.status === 404) set(r, { status: 'missing', build: null });
        else if (r.entry.status !== 'ok') set(r, { status: 'error' });
      })
      .finally(() => { r.loading = null; });
    return r.loading;
  }

  /** Put a row from a list or a create into the store. */
  function prime(gameId, build) {
    const r = record(gameId, build.id);
    if (r.pending || r.inFlight) return;
    r.rev += 1;
    set(r, { status: 'ok', build });
  }

  function send(r, patch, options) {
    const turn = ++r.turn;
    r.sending = patch;
    r.keepalive = !!options.keepalive;
    set(r, { saving: true, saveError: null });
    r.inFlight = Promise.resolve()
      // Never send for a record that has been dropped or cleared since.
      .then(() => (live(r) ? api.update(r.gameId, r.buildId, patch, options) : null))
      .then((build) => {
        if (!live(r)) return;
        if (turn !== r.turn) {
          // Overtaken, and answered after the newer request: the server may have
          // applied this one last, so send the current values of its fields again.
          if (r.done > turn && r.entry.build) {
            const current = Object.fromEntries(Object.keys(patch).map((k) => [k, r.entry.build[k]]));
            r.pending = { ...current, ...r.pending };
            flush(r.gameId, r.buildId);
          }
          return;
        }
        r.inFlight = null;
        r.done = turn;
        // Edits made while saving stay on top of the server's row.
        set(r, {
          build: { ...build, ...r.pending }, saving: false, dirty: !!r.pending, saved: !r.pending,
          saves: (r.entry.saves ?? 0) + (r.pending ? 0 : 1),
        });
      }, (err) => {
        if (!live(r) || turn !== r.turn) return; // a newer request carries these fields
        r.inFlight = null;
        if (err?.status === 404) {
          r.pending = null;
          set(r, { status: 'missing', build: null, saving: false, dirty: false });
          return;
        }
        // Keep the edit for a retry; newer values win.
        r.pending = { ...patch, ...r.pending };
        set(r, { saving: false, dirty: true, saveError: err?.message || 'Could not save.' });
      });
    return r.inFlight;
  }

  function flush(gameId, buildId, options = {}) {
    const r = records.get(keyOf(gameId, buildId));
    if (!r) return Promise.resolve();
    clearTimeout(r.timer);
    r.timer = null;
    // A page going away (keepalive) can't wait its turn, and a normal request
    // still under way may die with it: send everything unsaved again, now.
    const overtake = !!(options.keepalive && r.inFlight && (r.pending || !r.keepalive));
    if (r.inFlight && !overtake) {
      return r.inFlight.then(() => (r.entry.saveError ? undefined : flush(gameId, buildId, options)));
    }
    if (!r.pending && !overtake) return Promise.resolve();
    const patch = overtake ? { ...r.sending, ...r.pending } : r.pending;
    r.pending = null;
    return send(r, patch, options);
  }

  /** Apply {name?, subtitle?, data?}; `data` may be a function of the current data. */
  function update(gameId, buildId, change) {
    const r = records.get(keyOf(gameId, buildId));
    if (!r?.entry.build) return;
    const { build } = r.entry;
    const patch = { ...change };
    if (typeof patch.data === 'function') {
      patch.data = patch.data(build.data);
      if (patch.data === build.data) delete patch.data;
    }
    if (!Object.keys(patch).length) return;
    r.rev += 1;
    r.pending = { ...r.pending, ...patch };
    set(r, { build: { ...build, ...patch }, dirty: true, saved: false, saveError: null });
    clearTimeout(r.timer);
    r.timer = setTimeout(() => flush(gameId, buildId), delay);
  }

  /** Forget a build without saving (it is being deleted). */
  function drop(gameId, buildId) {
    const r = record(gameId, buildId);
    clearTimeout(r.timer);
    records.delete(keyOf(gameId, buildId));
    const gone = record(gameId, buildId);
    set(gone, { status: 'missing', build: null });
  }

  return {
    get: (gameId, buildId) => records.get(keyOf(gameId, buildId))?.entry ?? IDLE,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    load,
    prime,
    update,
    flush,
    drop,
    flushAll: (options) => Promise.all([...records.values()]
      .filter((r) => r.pending || r.inFlight) // a sign-out waits for both
      .map((r) => flush(r.gameId, r.buildId, options))),
    /** Sign-in or sign-out: nothing cached or waiting to be saved carries over. */
    setOwner(userId) {
      if (owner === userId) return;
      owner = userId;
      records.forEach((r) => clearTimeout(r.timer));
      records.clear();
      emit();
    },
  };
}
