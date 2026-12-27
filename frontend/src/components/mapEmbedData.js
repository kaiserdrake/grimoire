// What a ```map embed and its picker read about one map. Reads only.

import { api, getApiBase } from '@/utils/api';
import { decoratePins } from '@/utils/mapCategories.mjs';
import { disambiguatePinLabels } from '@/utils/mapPins.mjs';

// No clusters: opening one needs zoom, which a still embed doesn't have.
export const EMBED_MARKER_PREFS = { size: 28, scaleWithMap: false, cluster: false };

/** {status: 'ok', map, pins, categoriesById, apiBase} | {status: 'missing' | 'error'}. Never rejects. */
export async function loadEmbedMap(gameId, mapId) {
  try {
    const [map, rows, categories, apiBase] = await Promise.all([
      api.maps.get(mapId),
      api.pins.list(mapId),
      api.mapCategories.list(gameId).catch(() => []),
      getApiBase(),
    ]);
    // Another game's map counts as gone.
    if (String(map.game_id) !== String(gameId)) return { status: 'missing' };
    const categoriesById = new Map(categories.map((c) => [c.id, c]));
    const pins = disambiguatePinLabels(decoratePins(rows, categoriesById));
    return { status: 'ok', map, pins, categoriesById, apiBase };
  } catch (err) {
    return { status: err?.status === 404 ? 'missing' : 'error' };
  }
}
