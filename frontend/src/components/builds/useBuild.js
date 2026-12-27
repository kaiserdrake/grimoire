'use client';

// React side of the build store and build data note cache (utils/builds.js).

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { buildStore, noteCache } from '@/utils/builds';
import { computeStats, normalizeData } from '@/utils/buildCalc.mjs';
import { api, getApiBase } from '@/utils/api';
import { useAuth } from '@/context/AuthContext';

export { buildStore };

export function useBuildEntry(gameId, buildId) {
  const snapshot = () => buildStore.get(gameId, buildId);
  return useSyncExternalStore(buildStore.subscribe, snapshot, snapshot);
}

// Runs `load` now and whenever the tab is shown again.
function useRefresh(load, deps) {
  useEffect(() => {
    load();
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** onChange(fn) for a build's data: fn gets the data and returns the new one. */
function useBuildEdit(gameId, buildId) {
  return useCallback((fn) => buildStore.update(gameId, buildId, {
    data: (data) => {
      const current = normalizeData(data);
      const next = fn(current);
      return next === current ? data : next;
    },
  }), [gameId, buildId]);
}

/** The cache entry of the build's data note, or undefined without one. */
export function useBuildNote(gameId, noteId, userId) {
  const version = useSyncExternalStore(noteCache.subscribe, noteCache.version, noteCache.version);
  useRefresh(() => { if (noteId) noteCache.load(gameId, noteId); }, [gameId, noteId, userId]);
  return useMemo(
    () => (noteId ? noteCache.get(gameId, noteId) : undefined),
    [gameId, noteId, version], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** Everything a view of a build needs: the store entry, data, data note, totals and onChange. */
export function useBuild(gameId, buildId) {
  const { user } = useAuth();
  const userId = user?.id ?? null; // reload after another sign-in; AuthContext clears the stores
  useRefresh(() => { if (buildId) buildStore.load(gameId, buildId); }, [gameId, buildId, userId]);
  const entry = useBuildEntry(gameId, buildId);
  const data = useMemo(() => normalizeData(entry.build?.data), [entry.build?.data]);
  const note = useBuildNote(gameId, data.noteId, userId);
  const totals = useMemo(() => computeStats(data, note), [data, note]);
  return { entry, data, note, totals, onChange: useBuildEdit(gameId, buildId) };
}

/** A new build is blank; `data` is only given to duplicate one. */
export async function createBuild(gameId, { name, subtitle = '', data }) {
  const build = await api.builds.create(gameId, { name, subtitle, data });
  buildStore.prime(gameId, build);
  return build;
}

export function useApiBase() {
  const [base, setBase] = useState('');
  useEffect(() => {
    let alive = true;
    getApiBase().then((url) => { if (alive) setBase(url); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return base;
}

export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
