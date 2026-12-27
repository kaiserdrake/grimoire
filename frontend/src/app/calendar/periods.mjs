// Pure session preparation and month grouping for the Timeline (/calendar) page:
// what was being played in which period.

import { parseDate, diffDays, MONTH_SHORT } from './timeScale.mjs';

export const STATUS_KEYS = ['playing', 'completed', 'pend', 'dropped'];

export const monthKey = (year, month) => `${year}-${String(month + 1).padStart(2, '0')}`;

export function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return `${MONTH_SHORT[month - 1]} ${year}`;
}

/**
 * Sessions overlapping [rangeStart, rangeEnd], minus hidden statuses, with
 * parsed dates. An ongoing session ends `today`. `start`/`end` are the real
 * dates; `clampedStart`/`clampedEnd` are cut to the range.
 */
export function toSessionItems(sessions, rangeStart, rangeEnd, { today = new Date(), hidden = [] } = {}) {
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const items = [];
  for (const session of sessions) {
    const start = parseDate(session.start_date);
    if (!start) continue;
    const ongoing = !session.end_date;
    let end = ongoing ? now : parseDate(session.end_date);
    if (end < start) end = start;
    if (end < rangeStart || start > rangeEnd) continue;
    const status = STATUS_KEYS.includes(session.status) ? session.status : 'pend';
    if (hidden.includes(status)) continue;
    items.push({
      session,
      status,
      ongoing,
      start,
      end,
      days: diffDays(start, end) + 1,
      clampedStart: start < rangeStart ? rangeStart : start,
      clampedEnd: end > rangeEnd ? rangeEnd : end,
    });
  }
  return items;
}

const releaseDate = (item) => item.session.game_releases?.find((r) => r.date)?.date ?? '';

function compareItems(sortKey, sortDir) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return (a, b) => {
    const cmp = sortKey === 'release'
      ? releaseDate(a).localeCompare(releaseDate(b))
      : a.start - b.start;
    return (cmp * dir)
      || (b.start - a.start)
      || String(a.session.game_title).localeCompare(String(b.session.game_title));
  };
}

/**
 * Month buckets of the games active in each month; months without any are left
 * out. Newest month first, except when sorting by play date ascending.
 * `sortKey`: 'played' (session start) or 'release' (game release date).
 */
export function buildMonthBuckets(items, { sortKey = 'played', sortDir = 'desc' } = {}) {
  const byMonth = new Map();
  for (const item of items) {
    const { clampedStart, clampedEnd } = item;
    let year = clampedStart.getFullYear();
    let month = clampedStart.getMonth();
    while (year < clampedEnd.getFullYear() || (year === clampedEnd.getFullYear() && month <= clampedEnd.getMonth())) {
      const key = monthKey(year, month);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push(item);
      month += 1;
      if (month > 11) { month = 0; year += 1; }
    }
  }

  const oldestFirst = sortKey === 'played' && sortDir === 'asc';
  const compare = compareItems(sortKey, sortDir);
  return [...byMonth.keys()]
    .sort((a, b) => (oldestFirst ? a.localeCompare(b) : b.localeCompare(a)))
    .map((key) => {
      const entries = byMonth.get(key).sort(compare);
      return {
        key,
        label: monthLabel(key),
        entries,
        gameCount: new Set(entries.map((e) => e.session.game_id)).size,
      };
    });
}
