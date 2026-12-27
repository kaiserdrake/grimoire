// The app's build store and build data note cache (see buildStore.mjs, noteCache.mjs).
// Not a React module, so AuthContext can clear them on sign-out, when the build
// components are gone.

import { createBuildStore } from './buildStore.mjs';
import { createNoteCache } from './noteCache.mjs';
import { api } from './api';

export const buildStore = createBuildStore({ api: api.builds });
export const noteCache = createNoteCache({ get: api.builds.buildNote });

export function setBuildOwner(userId) {
  buildStore.setOwner(userId);
  noteCache.setOwner(userId);
}

if (typeof window !== 'undefined') {
  // Don't lose an edit still waiting out its pause when the page goes away.
  const saveNow = () => buildStore.flushAll({ keepalive: true });
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
  // api.js announces note writes, so builds follow an edited note at once.
  window.addEventListener('grimoire:note-saved', (e) => noteCache.saved(e.detail));
  window.addEventListener('grimoire:note-deleted', (e) => noteCache.removed(e.detail.id));
}
