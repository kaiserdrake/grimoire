// The build data notes, fetched and parsed once and shared by every build on
// screen. No React; the API is passed in.
//
// An entry is { status: 'loading' | 'ok' | 'missing' | 'error', title, ptId,
// catalog } (see parseBuildNote) and is replaced, never mutated.

import { parseBuildNote } from './buildShared.mjs';

const IDLE = Object.freeze({ status: 'loading' });

const found = (note) => ({
  status: 'ok', title: note.title, ptId: note.playthrough_id, catalog: parseBuildNote(note.content),
});

export function createNoteCache({ get }) {
  const records = new Map(); // `${gameId}:${noteId}` -> { noteId, entry, loading, rev }
  const listeners = new Set();
  let version = 0;
  let owner = null;

  const emit = () => { version += 1; listeners.forEach((fn) => fn()); };
  const set = (r, entry) => { r.entry = entry; r.rev += 1; emit(); };
  const matching = (noteId) => [...records.values()].filter((r) => r.noteId === Number(noteId));

  function load(gameId, noteId) {
    const key = `${gameId}:${noteId}`;
    if (!records.has(key)) records.set(key, { noteId: Number(noteId), entry: IDLE, loading: null, rev: 0 });
    const r = records.get(key);
    if (r.loading) return r.loading;
    // A save seen while this is in flight is newer than its answer.
    const rev = r.rev;
    const live = () => records.get(key) === r && r.rev === rev;
    r.loading = Promise.resolve()
      .then(() => get(gameId, noteId))
      .then((note) => { if (live()) set(r, found(note)); }, (err) => {
        if (!live()) return;
        if (err?.status === 404) set(r, { status: 'missing' });
        else if (r.entry.status !== 'ok') set(r, { status: 'error' });
      })
      .finally(() => { r.loading = null; });
    return r.loading;
  }

  return {
    get: (gameId, noteId) => records.get(`${gameId}:${noteId}`)?.entry ?? IDLE,
    version: () => version,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    load,
    /** A note was saved in this tab: take its new text. */
    saved(note) {
      for (const r of matching(note?.id)) {
        if (r.entry.status !== 'ok' || typeof note.content !== 'string') continue;
        set(r, found({ title: note.title, content: note.content, playthrough_id: r.entry.ptId }));
      }
    },
    removed(noteId) { matching(noteId).forEach((r) => set(r, { status: 'missing' })); },
    setOwner(userId) {
      if (owner === userId) return;
      owner = userId;
      records.clear();
      emit();
    },
  };
}
