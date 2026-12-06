// Pure scoring for the Examine Backlog "Suggest" feature. No imports, no I/O.
//
// Prefs shape (saved under the user setting `backlog_suggest_prefs`):
// {
//   length:    { dir: 'shortest' | 'longest' | 'none', weight: 0 | 1 | 2 },  // time_to_beat
//   rating:    { source: 'critics' | 'players' | 'both', weight: 0 | 1 | 2 }, // weight 0 = off
//   platforms: string[],                       // hard tier: matching games first ([] = off)
//   tagFirst:  'backlog' | 'wishlist' | 'mixed', // hard tier ('mixed' = off)
//   release:   { dir: 'newer' | 'older' | 'none', weight: 0 | 1 | 2 },  // earliest release date
//   genres:    { selected: string[], weight: 0 | 1 | 2 },               // favourite genres
// }
// Importance (weight): 0 = Off, 1 = Some, 2 = Strong. A weighted criterion is active only when
// weight > 0 and (for length/release) dir !== 'none'.

export const DEFAULT_PREFS = Object.freeze({
  length:    Object.freeze({ dir: 'shortest', weight: 2 }),
  rating:    Object.freeze({ source: 'both', weight: 0 }),
  platforms: Object.freeze([]),
  tagFirst:  'mixed',
  release:   Object.freeze({ dir: 'none', weight: 0 }),
  genres:    Object.freeze({ selected: Object.freeze([]), weight: 0 }),
});

const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const weightOf = (v, fallback) => (v === 0 || v === 1 || v === 2 ? v : fallback);
const strList = (v) => (Array.isArray(v)
  ? [...new Set(v.filter((x) => typeof x === 'string' && x.trim() !== ''))]
  : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// Returns a full, valid prefs object (fresh copy); anything unknown or invalid becomes the default.
export function normalizePrefs(raw) {
  const r = obj(raw);
  const d = DEFAULT_PREFS;
  const length = obj(r.length);
  const rating = obj(r.rating);
  const release = obj(r.release);
  const genres = obj(r.genres);
  return {
    length: {
      dir: pick(length.dir, ['shortest', 'longest', 'none'], d.length.dir),
      weight: weightOf(length.weight, d.length.weight),
    },
    rating: {
      source: pick(rating.source, ['critics', 'players', 'both'], d.rating.source),
      weight: weightOf(rating.weight, d.rating.weight),
    },
    platforms: strList(r.platforms),
    tagFirst: pick(r.tagFirst, ['backlog', 'wishlist', 'mixed'], d.tagFirst),
    release: {
      dir: pick(release.dir, ['newer', 'older', 'none'], d.release.dir),
      weight: weightOf(release.weight, d.release.weight),
    },
    genres: {
      selected: strList(genres.selected),
      weight: weightOf(genres.weight, d.genres.weight),
    },
  };
}

const parseReleases = (game) => {
  let r = game?.releases;
  if (typeof r === 'string') {
    try { r = JSON.parse(r); } catch { return []; }
  }
  return Array.isArray(r) ? r.filter((x) => x && typeof x === 'object') : [];
};

// Platforms the user chose for a playthrough, else every platform the game released on.
export function getPlatforms(game) {
  const fromPT = (game?.playthroughs || []).map((p) => p?.platform).filter(Boolean);
  if (fromPT.length) return [...new Set(fromPT)];
  return [...new Set(parseReleases(game).map((x) => x.platform).filter(Boolean))];
};

const posNum = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// pg returns NUMERIC as a string; NaN / null / '' count as missing.
const ratingNum = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
};

// Earliest valid YYYY-MM-DD release date as a timestamp, or null.
const earliestRelease = (game) => {
  let best = null;
  for (const r of parseReleases(game)) {
    if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const t = Date.parse(`${r.date}T00:00:00Z`);
    if (Number.isNaN(t)) continue;
    if (best === null || t < best) best = t;
  }
  return best;
};

const genreList = (game) => (Array.isArray(game?.genres) ? game.genres : []);

export function optionsFor(games) {
  const list = Array.isArray(games) ? games : [];
  const platformCounts = {};
  const genreCounts = {};
  const cov = { total: list.length, ttb: 0, rating: 0, critic: 0, release: 0 };
  for (const g of list) {
    for (const p of getPlatforms(g)) platformCounts[p] = (platformCounts[p] || 0) + 1;
    for (const x of new Set(genreList(g).filter(Boolean))) genreCounts[x] = (genreCounts[x] || 0) + 1;
    if (posNum(g.time_to_beat) !== null) cov.ttb++;
    if (ratingNum(g.rating) !== null) cov.rating++;
    if (ratingNum(g.aggregated_rating) !== null) cov.critic++;
    if (earliestRelease(g) !== null) cov.release++;
  }
  const byCount = (counts) => Object.keys(counts)
    .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
  return {
    platforms: byCount(platformCounts),
    genres: byCount(genreCounts),
    platformCounts,
    genreCounts,
    coverage: cov,
  };
}

// Percentile score strictly inside (0,1) for each value (mid-rank for ties), so a game with data
// always beats a game without (which scores 0). Returns Map value-index -> pct.
function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const cache = new Map();
  return (v) => {
    if (cache.has(v)) return cache.get(v);
    let less = 0;
    let eq = 0;
    for (const x of sorted) { if (x < v) less++; else if (x === v) eq++; }
    const pct = (less + eq / 2) / n;
    cache.set(v, pct);
    return pct;
  };
}

const EPS = 1e-9;
const fmtH = (h) => `${h % 1 === 0 ? h : h.toFixed(1)}h`;

export function suggestOrder(games, prefsRaw, currentIds) {
  const prefs = normalizePrefs(prefsRaw);
  const list = Array.isArray(games) ? games : [];
  const rank = new Map();
  (Array.isArray(currentIds) ? currentIds : []).forEach((id, i) => { if (!rank.has(id)) rank.set(id, i); });

  const ttb = new Map();
  const rel = new Map();
  for (const g of list) {
    const t = posNum(g.time_to_beat);
    if (t !== null) ttb.set(g.id, t);
    const e = earliestRelease(g);
    if (e !== null) rel.set(g.id, e);
  }
  const ttbPct = percentiles([...ttb.values()]);
  const relPct = percentiles([...rel.values()]);

  const useLength = prefs.length.weight > 0 && prefs.length.dir !== 'none';
  const useRating = prefs.rating.weight > 0;
  const useRelease = prefs.release.weight > 0 && prefs.release.dir !== 'none';
  const genreSet = new Set(prefs.genres.selected);
  const useGenres = prefs.genres.weight > 0 && genreSet.size > 0;
  const platSet = new Set(prefs.platforms);

  const ratingOf = (g) => {
    const c = ratingNum(g.aggregated_rating);
    const p = ratingNum(g.rating);
    if (prefs.rating.source === 'critics') return { v: c, label: 'critics' };
    if (prefs.rating.source === 'players') return { v: p, label: 'players' };
    const have = [c, p].filter((x) => x !== null);
    return { v: have.length ? have.reduce((a, b) => a + b, 0) / have.length : null, label: 'rating' };
  };

  const rows = list.map((g) => {
    const reasons = [];
    const matched = platSet.size ? getPlatforms(g).filter((p) => platSet.has(p)) : [];
    const platTier = platSet.size && !matched.length ? 1 : 0;
    if (matched.length) reasons.push(matched.join('/'));
    const tagTier = prefs.tagFirst === 'mixed' ? 0 : (g.tag === prefs.tagFirst ? 0 : 1);

    let sum = 0;
    let wsum = 0;
    if (useLength) {
      const t = ttb.get(g.id);
      let s = 0;
      if (t !== undefined) {
        const p = ttbPct(t);
        s = prefs.length.dir === 'shortest' ? 1 - p : p;
        reasons.push(fmtH(t));
      }
      sum += prefs.length.weight * s; wsum += prefs.length.weight;
    }
    if (useRating) {
      const { v, label } = ratingOf(g);
      let s = 0;
      if (v !== null) { s = v / 100; reasons.push(`${label} ${Math.round(v)}`); }
      sum += prefs.rating.weight * s; wsum += prefs.rating.weight;
    }
    if (useRelease) {
      const e = rel.get(g.id);
      let s = 0;
      if (e !== undefined) {
        const p = relPct(e);
        s = prefs.release.dir === 'newer' ? p : 1 - p;
        reasons.push(String(new Date(e).getUTCFullYear()));
      }
      sum += prefs.release.weight * s; wsum += prefs.release.weight;
    }
    if (useGenres) {
      const hit = genreList(g).filter((x) => genreSet.has(x));
      if (hit.length) reasons.push(hit.join('/'));
      sum += prefs.genres.weight * (hit.length ? 1 : 0); wsum += prefs.genres.weight;
    }
    const score = wsum > 0 ? sum / wsum : 0;
    return {
      id: g.id, platTier, tagTier, score, reasons,
      cur: rank.has(g.id) ? rank.get(g.id) : Infinity,
    };
  });

  rows.sort((a, b) => {
    if (a.platTier !== b.platTier) return a.platTier - b.platTier;
    if (a.tagTier !== b.tagTier) return a.tagTier - b.tagTier;
    if (Math.abs(a.score - b.score) > EPS) return b.score - a.score;
    if (a.cur !== b.cur) return a.cur < b.cur ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const reasons = {};
  for (const r of rows) reasons[r.id] = r.reasons;
  return { ids: rows.map((r) => r.id), reasons };
}

// delta > 0 means the game moves up, < 0 down, 0 same, null new (not in currentIds).
export function diffOrders(currentIds, suggestedIds) {
  const cur = new Map();
  (currentIds || []).forEach((id, i) => { if (!cur.has(id)) cur.set(id, i + 1); });
  let moved = 0;
  let unchanged = 0;
  let added = 0;
  const rows = (suggestedIds || []).map((id, i) => {
    const to = i + 1;
    const from = cur.has(id) ? cur.get(id) : null;
    const delta = from === null ? null : from - to;
    if (delta === null) added++;
    else if (delta === 0) unchanged++;
    else moved++;
    return { id, from, to, delta };
  });
  return { rows, moved, unchanged, added };
}

// Load-time merge: saved order first (unknown ids dropped), new games after, ordered by prefs.
// Returns game objects.
export function mergeSavedOrder(games, savedIds, prefs) {
  const list = Array.isArray(games) ? games : [];
  const saved = Array.isArray(savedIds) ? savedIds : [];
  const byId = new Map(list.map((g) => [g.id, g]));
  const seen = new Set();
  const head = [];
  for (const id of saved) {
    const g = byId.get(id);
    if (g && !seen.has(id)) { seen.add(id); head.push(g); }
  }
  const { ids } = suggestOrder(list, prefs, [...seen]);
  const tail = ids.filter((id) => !seen.has(id)).map((id) => byId.get(id));
  return [...head, ...tail];
}
