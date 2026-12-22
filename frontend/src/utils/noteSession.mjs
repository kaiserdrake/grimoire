// Shared across Notes tab mounts so a returning editor joins any pending write.
export function createNoteSession(initial, publish, backup = () => false) {
  let state = initial;
  let pending = null;
  let request = 0;
  let closed = false;

  // Typing updates the controlled editor and the save queue immediately.
  // Only publish a new page snapshot after a short pause in typing.
  let preview = initial;
  let timer;
  const listeners = new Set();
  const subscribe = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  function publishPreview() {
    preview = state;
    for (const listener of listeners) listener();
  }

  function update(changes, typing = false) {
    state = { ...state, ...changes };
    clearTimeout(timer);
    if (typing) {
      timer = setTimeout(publishPreview, 180);
      for (const listener of listeners) listener();
    } else {
      publishPreview();
    }
    publish?.(state);
  }

  function select(activePtId, activeFileId, content = '') {
    if (closed) return;
    request++;
    pending = null;
    update({ activePtId, activeFileId, content, saved: content, saving: false });
  }

  function edit(fileId, content, typing = false) {
    if (closed || fileId == null || fileId !== state.activeFileId) return false;
    update({ content }, typing);
    return true;
  }

  function unsaved() {
    return !closed && (state.saving || state.content !== state.saved);
  }

  function close() {
    if (unsaved()) backup(state);
    request++;
    clearTimeout(timer);
    closed = true;
    state = initial;
    pending = null;
  }

  // Serialize writes, including an edit back to the original text during a PUT.
  function flush(write) {
    if (pending) return pending;
    if (!unsaved()) return true;
    const fileId = state.activeFileId;
    update({ saving: true });
    pending = (async () => {
      try {
        while (state.content !== state.saved) {
          const { content } = state;
          const result = await write(fileId, content);
          if (closed || state.activeFileId !== fileId) return false;
          if (result === 'missing') {
            // Preserve even edits made after the failed PUT started.
            if (!backup(state)) return false;
            update({ activeFileId: null, content: '', saved: '' });
            break;
          }
          if (!result) return false;
          update({ saved: content });
        }
        return true;
      } finally {
        if (!closed && (state.activeFileId === fileId || state.activeFileId == null)) {
          pending = null;
          update({ saving: false });
        }
      }
    })();
    return pending;
  }

  async function open(ptId, fileId, read, write, confirmDiscard = () => false) {
    if (closed) return false;
    const token = ++request;
    const reselect = fileId != null && fileId === state.activeFileId;
    if (reselect && unsaved()) {
      await flush(write);
      return token === request && fileId === state.activeFileId;
    }

    async function ready() {
      const saved = await flush(write);
      if (token !== request) return false;
      if (!saved && confirmDiscard()) {
        update({ content: state.saved });
        return true;
      }
      return saved && !unsaved();
    }

    if (unsaved() && !await ready()) return false;
    if (token !== request) return false;
    const before = state;
    let file;
    try {
      file = fileId == null ? null : await read(fileId);
    } catch (err) {
      if (token !== request) return false;
      throw err;
    }
    if (token !== request) return false;
    // Even a completed autosave during this GET makes a same-file response stale.
    if (reselect && before !== state) return false;
    if (unsaved() && !await ready()) return false;
    if (token !== request || unsaved()) return false;
    select(ptId, fileId, file?.content || '');
    return true;
  }

  function beforeUnload(event) {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = true;
  }

  function pageHide(write) {
    // A queued write may never start once the browser tears down this page.
    if (unsaved()) return write(state.activeFileId, state.content);
  }

  return { subscribe, preview: () => preview, edit, flush, open, select, close, beforeUnload, pageHide,
    cancelOpen: () => { request++; }, current: () => state };
}
