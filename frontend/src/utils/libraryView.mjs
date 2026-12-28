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

// Chips for the summary strip: the categories being shown, in menu order.
export function filterChips({ keys, active }) {
  return keys.filter((k) => active.includes(k));
}
