import { groupPinsByMap } from './mapCategories.mjs';

// The route already identifies one playthrough. Start its list immediately,
// but only use results for playthroughs that still belong to this game.
export async function loadGameFiles(api, gameId, initialPtId, list) {
  const first = Number(initialPtId) > 0
    ? list(initialPtId).then(files => ({ files }), error => ({ error }))
    : null;
  const pts = await api.playthroughs.list(gameId);
  const entries = await Promise.all(pts.map(async pt => {
    if (first && String(pt.id) === String(initialPtId)) {
      const { files, error } = await first;
      if (error) throw error;
      return [pt.id, files];
    }
    return [pt.id, await list(pt.id)];
  }));
  return { pts, byPt: Object.fromEntries(entries) };
}

// Start a known file while the sidebar loads. A save or edit in the meantime
// invalidates the response, even if the text later returns to its old value.
export function prepareNoteRead(session, fileId, get) {
  const before = session.current();
  if (!Number.isSafeInteger(fileId) || fileId <= 0 || before.saving || before.saved !== before.content) return get;
  const request = get(fileId).then(file => ({ file }), error => ({ error }));
  return async id => {
    if (fileId !== id || before !== session.current()) return get(id);
    const { file, error } = await request;
    if (error) throw error;
    return file;
  };
}

export async function loadMapData(api, id, initialPtId) {
  const [game, { pts, byPt }, categories, pins] = await Promise.all([
    api.games.get(id),
    loadGameFiles(api, id, initialPtId, api.maps.list),
    api.mapCategories.list(id).catch(() => null),
    api.pins.listForGame(id).catch(err => {
      if (err?.status !== 404) throw err;
      return null;
    }),
  ]);
  const allMaps = Object.values(byPt).flat();
  const ids = allMaps.map(map => map.id);
  // Older servers have no game-wide pin endpoint.
  const pinsObj = pins ? groupPinsByMap(pins, ids) : Object.fromEntries(
    await Promise.all(ids.map(async mapId => [mapId, await api.pins.list(mapId).catch(() => [])]))
  );
  return { game, pts, byPt, categories, allMaps, pinsObj };
}
