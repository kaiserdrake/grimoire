// Writing an existing note from outside the Notes tab, without overwriting
// anything newer. Used by the skill editor. The API and the Notes tab's session
// (noteSession.mjs) are passed in.
//
//  - Unsaved changes the Notes tab holds for this note are saved first.
//  - The change is applied to the note as it is on the server now, and saved only
//    if it is still that (`expected`, else 409); then it is read and applied again.
//  - A Notes tab holding the note takes the new text, so it can't write the old
//    text back.
//  - A note locked in the Notes tab is not written.

export const NOTE_LOCKED = 'This note is locked in the Notes tab. Unlock it there to change it.';
const UNSAVED = 'The Notes tab has changes to this note that could not be saved. Open it there first; nothing was changed.';
const BUSY = 'The note kept changing while saving, so nothing was saved. Try again.';

/** Whether the note was locked with the lock button in the Notes tab, on this device. */
export function isNoteLocked(noteId, storage = globalThis.localStorage) {
  try {
    return Boolean(JSON.parse(storage.getItem('grimoire:notesLocked') || '{}')?.[noteId]);
  } catch {
    return false;
  }
}

const holds = (session, noteId) => session?.current().activeFileId === noteId;
const unsaved = (session) => session.current().saving || session.current().content !== session.current().saved;

/** Save what the Notes tab has pending for the note. False when it can't be. */
export async function settleNote({ api, session, noteId }) {
  if (!holds(session, noteId) || !unsaved(session)) return true;
  const saved = await session.flush(async (fileId, content) => {
    try {
      await api.save(fileId, { content, expected: session.current().saved });
      return true;
    } catch {
      return false;
    }
  });
  return Boolean(saved) && holds(session, noteId) && !unsaved(session);
}

/**
 * Apply `change(content)` → { content } | { error, conflict? } to the note.
 * Resolves with { content } as saved, or { error, conflict?, content? } where
 * content is the note's current text if it was read.
 */
export async function writeNote({ api, session, noteId, change, locked = isNoteLocked }) {
  if (locked(noteId)) return { error: NOTE_LOCKED };
  if (!await settleNote({ api, session, noteId })) return { error: UNSAVED };
  let current;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    current = (await api.get(noteId)).content ?? '';
    const next = change(current);
    if (next.error) return { ...next, content: current };
    if (next.content === current) return { content: current };
    // Typing or locking may have happened while the note was read.
    if (locked(noteId)) return { error: NOTE_LOCKED, content: current };
    if (holds(session, noteId) && unsaved(session)) return { error: UNSAVED, content: current };
    try {
      const { content } = await api.save(noteId, { content: next.content, expected: current });
      if (holds(session, noteId) && !unsaved(session)) {
        session.select(session.current().activePtId, noteId, content);
      }
      return { content };
    } catch (err) {
      if (err?.status !== 409) throw err;
    }
  }
  return { error: BUSY, content: current };
}
