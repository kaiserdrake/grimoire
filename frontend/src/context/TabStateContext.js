'use client';

import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { useToast } from '@chakra-ui/react';
import { useAuth } from './AuthContext';
import { api } from '@/utils/api';
import { createNoteSession } from '@/utils/noteSession.mjs';

const emptyNotes = {
  activePtId: null, activeFileId: null, editorMode: 'edit',
  content: '', saving: false, saved: '',
};

const TabStateContext = createContext(null);

const STORAGE_KEY = 'grimoire:listViewMode';

function getInitialViewMode() {
  if (typeof window === 'undefined') return 'list';
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'grid' || stored === 'list') return stored;
  } catch {}
  return 'list';
}

export const TabStateProvider = ({ children }) => {
  // ── List tab ──────────────────────────────────────────────────────────────
  const [listState, setListState] = useState({
    activeFilters: ['playing', 'wishlist', 'favorite', 'completed', 'pend', 'other'],
    grouped:       false,
    search:        '',
    showSearch:    false,
    sortBy:        'default',
    viewMode:      getInitialViewMode(),
  });

  // ── Timeline tab ─────────────────────────────────────────────────────────
  const [calendarState, setCalendarState] = useState({

    preset: '6m',
  });

  // ── Notes tab ────────────────────────────────────────────────────────────
  const { user } = useAuth();
  const owner = user?.id ?? null;
  const toast = useToast();
  const [notesState, setNotesState] = useState(emptyNotes);
  const [noteSession, setNoteSession] = useState(makeSession);
  const previous = useRef(noteSession);

  function makeSession() {
    return createNoteSession({ ...emptyNotes, owner }, setNotesState, ({ activeFileId, content }) => {
      const key = `grimoire:draft:${owner}:${activeFileId}:${Date.now()}`;
      try {
        localStorage.setItem(key, content);
      } catch {
        toast({ title: 'Could not back up unsaved note', status: 'error', duration: null, isClosable: true });
        return false;
      }
      toast({ title: 'Note could not be saved', description: `Draft backed up in browser local storage under ${key}.`,
        status: 'warning', duration: null, isClosable: true });
      return true;
    });
  }

  // Never render a previous account's editor, even for one frame.
  if (noteSession.current().owner !== owner) {
    const next = makeSession();
    setNoteSession(next);
    setNotesState(next.current());
  }

  useLayoutEffect(() => {
    if (previous.current !== noteSession) previous.current.close();
    previous.current = noteSession;

    // Also protect outstanding writes after navigating away from the Notes tab.
    const hide = () => noteSession.pageHide((fileId, content) =>
      api.noteFiles.save(fileId, { content }, true).catch(() => {}));
    window.addEventListener('pagehide', hide);
    window.addEventListener('beforeunload', noteSession.beforeUnload);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('beforeunload', noteSession.beforeUnload);
    };
  }, [noteSession]);

  // ── Map tab ───────────────────────────────────────────────────────────────
  const [mapState, setMapState] = useState({
    activeMap:    null, // full map object (has image_url, name, etc.)
    activeMapId:  null, // redundant but kept for quick ID checks
    activePtId:   null,
    activePinId:  null,
  });

  return (
    <TabStateContext.Provider value={{
      listState,     setListState,
      calendarState, setCalendarState,
      notesState,    noteSession,
      mapState,      setMapState,

    }}>
      {children}
    </TabStateContext.Provider>
  );
};

export const useTabState = () => useContext(TabStateContext);
