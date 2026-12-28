// Finding entries among a build data note's items and skills: search, filters,
// the rows a picker shows and the recent picks. An entry is
// { name, mods, max?, fill?, group? }.

import { NODE_FILLS, matchStat, nameKey } from './buildShared.mjs';

export const ROW_LIMIT = 100; // rows rendered; typing narrows the rest down
export const RECENT_LIMIT = 5;

// Name, group, colour and the stats modified.
const searchText = (entry) => nameKey([entry.name, entry.group, entry.fill, ...(entry.mods ?? []).map((m) => m.stat)]
  .filter(Boolean).join(' '));

/** Whether any of the entry's modifiers counts towards the attribute { name, suffix }. */
export function modifies(entry, stat) {
  const only = new Map([[nameKey(stat.name), stat]]);
  return (entry.mods ?? []).some((mod) => Boolean(matchStat(only, mod)));
}

/** Entries matching every word of `query` and each filter that is set. */
export function searchEntries(entries, { query = '', group = '', fill = '', stat = null } = {}) {
  const words = nameKey(query).split(' ').filter(Boolean);
  const inGroup = nameKey(group);
  return entries.filter((entry) => {
    if (inGroup && nameKey(entry.group) !== inGroup) return false;
    if (fill && entry.fill !== fill) return false;
    if (stat && !modifies(entry, stat)) return false;
    if (!words.length) return true;
    const text = searchText(entry);
    return words.every((word) => text.includes(word));
  });
}

/** The attributes to offer as chips: the build's, then the others the note lists. */
export const chipStats = (stats, listed) => [...new Map([...listed ?? [], ...stats]).values()];

/** The filters worth offering: only those at least one entry answers to. */
export function facets(entries, groups = [], stats = []) {
  const used = new Set(entries.map((e) => nameKey(e.group)));
  return {
    groups: groups.filter((g) => used.has(nameKey(g))),
    fills: NODE_FILLS.filter((fill) => entries.some((e) => e.fill === fill)),
    stats: [...stats].filter((stat) => entries.some((e) => modifies(e, stat))),
  };
}

/**
 * The rows to show: { sections: [{ key, label, rows }], rows, total, hidden }.
 * Without a search or filter the current pick comes first, so recent ones never
 * push it out of view, then those, then all the rest. `total` counts every
 * match, `hidden` the matches past the limit.
 */
export function pickerRows(entries, { query = '', group = '', fill = '', stat = null, current = '', recent = [] } = {}, limit = ROW_LIMIT) {
  const found = searchEntries(entries, { query, group, fill, stat });
  const filtered = Boolean(nameKey(query) || group || fill || stat);
  const sections = [];
  let rest = found;
  const take = (key, label, rows) => {
    if (!rows.length) return;
    sections.push({ key, label, rows });
    const taken = new Set(rows);
    rest = rest.filter((e) => !taken.has(e));
  };
  if (!filtered) {
    const byName = new Map(found.map((e) => [nameKey(e.name), e]));
    const picked = byName.get(nameKey(current));
    take('current', 'Current', picked ? [picked] : []);
    take('recent', 'Recent', [...new Set(recent.map((name) => byName.get(nameKey(name))))]
      .filter((e) => e && e !== picked).slice(0, RECENT_LIMIT));
  }
  const shown = sections.reduce((n, s) => n + s.rows.length, 0);
  const more = rest.slice(0, Math.max(0, limit - shown));
  const hidden = rest.length - more.length;
  if (more.length) {
    sections.push({ key: 'all', label: `${filtered ? 'Matches' : 'All'} (${found.length})`, rows: more });
  }
  return { sections, rows: sections.flatMap((s) => s.rows), total: found.length, hidden };
}

// Recent picks, per game, data note and list ("skills", or "item:<slot type>").
export const recentKey = (gameId, noteId, list) => `grimoire:buildRecent:${gameId}:${noteId}:${list}`;

// Storage can be off or full; recents are only a convenience.
export function readRecent(key, storage) {
  try {
    const list = JSON.parse((storage ?? globalThis.localStorage).getItem(key));
    return Array.isArray(list) ? list.filter((n) => typeof n === 'string').slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function addRecent(key, name, storage) {
  if (!name) return;
  try {
    const list = [name, ...readRecent(key, storage).filter((n) => nameKey(n) !== nameKey(name))];
    (storage ?? globalThis.localStorage).setItem(key, JSON.stringify(list.slice(0, RECENT_LIMIT)));
  } catch { /* not kept */ }
}
