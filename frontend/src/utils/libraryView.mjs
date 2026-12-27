// What the dashboard shows, hides and labels. Pure, so it can be tested.

export const DEFAULT_FILTERS = ['playing', 'wishlist', 'favorite', 'completed', 'pend', 'other'];

const PT_STATUSES = ['playing', 'pend', 'completed', 'dropped']; // most current first

const statusesOf = (game) => new Set((game.playthroughs ?? []).map((p) => p.status));

// The filter keys a game matches; it is listed when any of them is switched on.
export function gameCategories(game) {
  const statuses = statusesOf(game);
  const keys = PT_STATUSES.filter((s) => statuses.has(s));
  if (game.tag && !keys.includes(game.tag)) keys.push(game.tag);
  if (!game.tag && !(game.playthroughs ?? []).length) keys.push('other');
  return keys;
}

// The one status a cover card shows: the playthroughs first, else the list tag.
export function cardStatus(game) {
  const statuses = statusesOf(game);
  return PT_STATUSES.find((s) => statuses.has(s)) ?? game.tag ?? null;
}

export function isDefaultFilters(active) {
  return active.length === DEFAULT_FILTERS.length && DEFAULT_FILTERS.every((k) => active.includes(k));
}

// Chips for the summary strip. With most filters on, name what is hidden
// (and how many games each would bring back); with few on, name what is shown.
export function filterChips({ keys, active, games, shown }) {
  const off = keys.filter((k) => !active.includes(k));
  if (off.length > keys.length - off.length) {
    return { mode: 'only', chips: keys.filter((k) => active.includes(k)) };
  }
  const shownIds = new Set(shown.map((g) => g.id));
  const hidden = games.filter((g) => !shownIds.has(g.id)).map(gameCategories);
  return {
    mode: 'hidden',
    chips: off
      .map((key) => ({ key, count: hidden.filter((cats) => cats.includes(key)).length }))
      .filter((c) => c.count > 0),
  };
}
