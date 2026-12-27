import { withIconSrc } from './mapCategories.mjs';

let configRequest;

export function getApiBase() {
  if (!configRequest) {
    configRequest = fetch('/api/config').then(async res => {
      if (!res.ok) throw new APIError('Could not load configuration', res.status);
      const { apiUrl } = await res.json();
      if (typeof apiUrl !== 'string') throw new Error('Missing API URL');
      return apiUrl;
    }).catch(err => {
      configRequest = null;
      throw err;
    });
  }
  return configRequest;
}

export class APIError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const apiFetch = async (path, options = {}) => {
  const base = await getApiBase();
  const res = await fetch(`${base}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new APIError(body.message || 'Request failed', res.status);
  }
  return res.json();
};

// Tells listeners in this tab (the build data notes) that a note changed.
const announce = (type, detail) => (result) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(type, { detail: detail ?? result }));
  return result;
};

const shareLink = (path, reset) => reset
  ? apiFetch(`${path}/reset`, { method: 'POST' })
  : apiFetch(path);

export const api = {
  // Auth
  auth: {
    login: (data) => apiFetch('/api/login', { method: 'POST', body: JSON.stringify(data) }),
    logout: () => apiFetch('/api/logout', { method: 'POST' }),
    me: () => apiFetch('/api/me'),
  },

  // IGDB
  igdb: {
    search: (q) => apiFetch(`/api/igdb/search?q=${encodeURIComponent(q)}`),
    getCredentials: ()     => apiFetch('/api/igdb/credentials'),
    setCredentials: (data) => apiFetch('/api/igdb/credentials', { method: 'PUT', body: JSON.stringify(data) }),
  },

  // Games
  games: {
    list: (tag) => apiFetch(`/api/games${tag ? `?tag=${tag}` : ''}`),
    get: (id) => apiFetch(`/api/games/${id}`),
    create: (data) => apiFetch('/api/games', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/api/games/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateTag: (id, tag) => apiFetch(`/api/games/${id}/tag`, { method: 'PATCH', body: JSON.stringify({ tag }) }),
    delete: (id) => apiFetch(`/api/games/${id}`, { method: 'DELETE' }),
    fetchRatings:  (id) => apiFetch(`/api/games/${id}/fetch-ratings`, { method: 'POST' }),
    updateRemarks: (id, data) => apiFetch(`/api/games/${id}/remarks`, { method: 'PATCH', body: JSON.stringify(data) }),
  },

  // Playthroughs
  playthroughs: {
    list: (gameId) => apiFetch(`/api/games/${gameId}/playthroughs`),
    create: (gameId, data) => apiFetch(`/api/games/${gameId}/playthroughs`, { method: 'POST', body: JSON.stringify(data) }),
    update: (ptId, data) => apiFetch(`/api/playthroughs/${ptId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (ptId) => apiFetch(`/api/playthroughs/${ptId}`, { method: 'DELETE' }),
  },

  // Sessions (scoped to playthrough)
  sessions: {
    list: (ptId) => apiFetch(`/api/playthroughs/${ptId}/sessions`),
    create: (ptId, data) => apiFetch(`/api/playthroughs/${ptId}/sessions`, { method: 'POST', body: JSON.stringify(data) }),
    update: (ptId, sessionId, data) => apiFetch(`/api/playthroughs/${ptId}/sessions/${sessionId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (ptId, sessionId) => apiFetch(`/api/playthroughs/${ptId}/sessions/${sessionId}`, { method: 'DELETE' }),
  },

  // Notes (scoped to playthrough)
  notes: {
    get: (ptId) => apiFetch(`/api/playthroughs/${ptId}/notes`),
    save: (ptId, content) => apiFetch(`/api/playthroughs/${ptId}/notes`, { method: 'PUT', body: JSON.stringify({ content }) }),
  },

  focusReadmeUrl: async (reset = false) => {
    const { name, focus_share_key } = await shareLink('/api/focus/readme/share', reset);
    const params = new URLSearchParams({ user: name, key: focus_share_key });
    return `${await getApiBase()}/api/focus/readme/raw?${params}`;
  },

  // Note Files (multi-file notes per playthrough)
  noteFiles: {
    rawUrl: async (fileId, reset = false) => {
      const { share_token } = await shareLink(`/api/note-files/${fileId}/share`, reset);
      return `${await getApiBase()}/api/note-files/${fileId}/raw?token=${share_token}`;
    },
    list:   (ptId)         => apiFetch(`/api/playthroughs/${ptId}/note-files`),
    create: (ptId, data)   => apiFetch(`/api/playthroughs/${ptId}/note-files`, { method: 'POST', body: JSON.stringify(data) }),
    get:    (fileId)       => apiFetch(`/api/note-files/${fileId}`),
    save:   (fileId, data, keepalive = false) => {
      const body = JSON.stringify(data);
      return apiFetch(`/api/note-files/${fileId}`, { method: 'PUT', body, keepalive: keepalive && new Blob([body]).size <= 65536 })
        .then(announce('grimoire:note-saved'));
    },
    delete: (fileId)       => apiFetch(`/api/note-files/${fileId}`, { method: 'DELETE' })
      .then(announce('grimoire:note-deleted', { id: fileId })),
  },

  // Attachments (game-scoped, set = 'maps' | 'notes')
  attachments: {
    list: (gameId, set) => apiFetch(`/api/games/${gameId}/attachments${set ? `?set=${set}` : ''}`),

    // Upload a local file — returns the attachment record
    upload: async (gameId, set, file) => {
      const form = new FormData();
      form.append('file', file);
      const base = await getApiBase();
      const res = await fetch(`${base}/api/games/${gameId}/attachments/${set}`, {
        method: 'POST',
        credentials: 'include',
        body: form, // no Content-Type header — browser sets multipart boundary
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ message: res.statusText }));
        throw new APIError(body.message || 'Upload failed', res.status);
      }
      return res.json();
    },

    // Fetch a remote URL server-side — returns the attachment record
    fromUrl: (gameId, set, url) =>
      apiFetch(`/api/games/${gameId}/attachments/${set}`, {
        method: 'POST',
        body: JSON.stringify({ url }),
      }),

    delete: (attachmentId) => apiFetch(`/api/attachments/${attachmentId}`, { method: 'DELETE' }),

    // Notes/maps images of a game that nothing references any more (settings cleanup).
    unused: (gameId) => apiFetch(`/api/games/${gameId}/attachments/unused`),
    deleteUnused: (gameId, ids) =>
      apiFetch(`/api/games/${gameId}/attachments/unused`, { method: 'DELETE', body: JSON.stringify({ ids }) }),
  },

  // Maps (scoped to playthrough)
  maps: {
    list:   (ptId)               => apiFetch(`/api/playthroughs/${ptId}/maps`),
    get:    (mapId)              => apiFetch(`/api/maps/${mapId}`),
    // data = { name, attachment_id }
    create: (ptId, data)         => apiFetch(`/api/playthroughs/${ptId}/maps`, { method: 'POST', body: JSON.stringify(data) }),
    // data = { attachment_id, pins?: [{ id, x_percent, y_percent }] }
    updateImage: (mapId, data)   => apiFetch(`/api/maps/${mapId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    // Rename only: PATCH { name }
    rename: (mapId, name)        => apiFetch(`/api/maps/${mapId}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
    // body = { parent_map_id: number|null, position?: number } -> { maps } (the playthrough's layout rows)
    setLayer: (mapId, body)      => apiFetch(`/api/maps/${mapId}/layer`, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: (mapId)              => apiFetch(`/api/maps/${mapId}`, { method: 'DELETE' }),
  },

  // Map categories (pin types), game-scoped. Every returned category carries `icon_src`
  // (a vetted absolute URL for an image icon, else null) via withIconSrc.
  mapCategories: {
    // -> category[]
    list:    async (gameId) => {
      const [base, rows] = await Promise.all([getApiBase(), apiFetch(`/api/games/${gameId}/map-categories`)]);
      return rows.map((c) => withIconSrc(c, base));
    },
    // data = { label, group_name?, color, icon, trackable?, min_zoom? } -> category
    create:  async (gameId, data) => {
      const cat = await apiFetch(`/api/games/${gameId}/map-categories`, { method: 'POST', body: JSON.stringify(data) });
      return withIconSrc(cat, await getApiBase());
    },
    // data = any subset of the create fields -> category
    update:  async (id, data) => {
      const cat = await apiFetch(`/api/map-categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
      return withIconSrc(cat, await getApiBase());
    },
    // -> { uncategorised: n }
    delete:  (id) => apiFetch(`/api/map-categories/${id}`, { method: 'DELETE' }),
    // ids = int[] in the new order -> category[]
    reorder: async (gameId, ids) => {
      const [base, rows] = await Promise.all([
        getApiBase(),
        apiFetch(`/api/games/${gameId}/map-categories/order`, { method: 'PUT', body: JSON.stringify({ ids }) }),
      ]);
      return rows.map((c) => withIconSrc(c, base));
    },
    // -> { adopted: n }
    adopt:   (id) => apiFetch(`/api/map-categories/${id}/adopt`, { method: 'POST' }),
  },

  // Pins
  pins: {
    // Every pin of the game's maps in one request (same row shape as list)
    listForGame: (gameId)        => apiFetch(`/api/games/${gameId}/map-pins`),
    list:   (mapId)              => apiFetch(`/api/maps/${mapId}/pins`),
    create: (mapId, data)        => apiFetch(`/api/maps/${mapId}/pins`, { method: 'POST', body: JSON.stringify(data) }),
    update: (mapId, pinId, data) => apiFetch(`/api/maps/${mapId}/pins/${pinId}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (mapId, pinId)       => apiFetch(`/api/maps/${mapId}/pins/${pinId}`, { method: 'DELETE' }),
  },

  // Character builds, game-scoped. Row: { id, game_id, name, subtitle, data, created_at, updated_at }
  builds: {
    list:   (gameId)          => apiFetch(`/api/games/${gameId}/builds`),
    get:    (gameId, buildId) => apiFetch(`/api/games/${gameId}/builds/${buildId}`),
    // data = { name, subtitle?, data? }
    create: (gameId, data)    => apiFetch(`/api/games/${gameId}/builds`, { method: 'POST', body: JSON.stringify(data) }),
    update: (gameId, buildId, patch, { keepalive = false } = {}) => {
      const body = JSON.stringify(patch);
      return apiFetch(`/api/games/${gameId}/builds/${buildId}`,
        { method: 'PATCH', body, keepalive: keepalive && new Blob([body]).size <= 65536 });
    },
    delete: (gameId, buildId) => apiFetch(`/api/games/${gameId}/builds/${buildId}`, { method: 'DELETE' }),
    // A note of this game that builds read: { id, title, content, playthrough_id }
    buildNote: (gameId, noteId) => apiFetch(`/api/games/${gameId}/note-files/${noteId}`),
  },

  // Users
  users: {
    list:           ()           => apiFetch('/api/users'),
    create:         (data)       => apiFetch('/api/users', { method: 'POST', body: JSON.stringify(data) }),
    delete:         (id)         => apiFetch(`/api/users/${id}`, { method: 'DELETE' }),
    changePassword: (id, data)   => apiFetch(`/api/users/${id}/password`, { method: 'PATCH', body: JSON.stringify(data) }),
    changeEmail:    (id, data)   => apiFetch(`/api/users/${id}/email`,    { method: 'PATCH', body: JSON.stringify(data) }),
    export: async (id, filename) => {
      const base = await getApiBase();
      const res = await fetch(`${base}/api/users/${id}/export`, { credentials: 'include' });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    },
  },

  // Calendar
  calendar: {
    sessions: () => apiFetch('/api/calendar/sessions'),
  },

  // User settings (key/value store)
  settings: {
    get: (key)         => apiFetch(`/api/settings/${key}`),
    set: (key, value)  => apiFetch(`/api/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  },

  // API tokens (session-only; the app itself never sends Bearer)
  tokens: {
    list:   ()     => apiFetch('/api/tokens'),
    // data = { name, scope: 'read'|'write', expiresInDays: 30|90|365|null }
    create: (data) => apiFetch('/api/tokens', { method: 'POST', body: JSON.stringify(data) }),
    revoke: (id)   => apiFetch(`/api/tokens/${id}`, { method: 'DELETE' }),
  },

  // Bulletin board
  bulletin: {
    list:       ()       => apiFetch('/api/bulletin'),
    publish:    (data)   => apiFetch('/api/bulletin', { method: 'POST', body: JSON.stringify(data) }),
    getContent: (id)     => apiFetch(`/api/bulletin/${id}/content`),
    delete:     (id)     => apiFetch(`/api/bulletin/${id}`, { method: 'DELETE' }),
  },

};

export { APIError as default };
