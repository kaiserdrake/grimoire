import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFS, normalizePrefs, getPlatforms, optionsFor,
  suggestOrder, diffOrders, mergeSavedOrder,
} from '../src/utils/backlogSuggest.mjs';

const g = (id, extra = {}) => ({ id, title: `G${id}`, tag: 'backlog', ...extra });
const prefs = (over = {}) => normalizePrefs({ ...DEFAULT_PREFS, ...over });
const none = { length: { dir: 'none', weight: 0 } };
const ids = (games, p, cur = []) => suggestOrder(games, p, cur).ids;

test('default prefs reproduce shortest-first with unknowns last', () => {
  const games = [g(1, { time_to_beat: 30 }), g(2), g(3, { time_to_beat: 5 }), g(4, { time_to_beat: 12 }), g(5, { time_to_beat: 100 })];
  const old = [...games].sort((a, b) => (a.time_to_beat ?? Infinity) - (b.time_to_beat ?? Infinity)).map((x) => x.id);
  assert.deepEqual(ids(games, DEFAULT_PREFS, [1, 2, 3, 4, 5]), old);
  assert.deepEqual(old, [3, 4, 1, 5, 2]);
});

test('longest first keeps unknown time-to-beat last in both directions', () => {
  const games = [g(1, { time_to_beat: 30 }), g(2), g(3, { time_to_beat: 5 }), g(4, { time_to_beat: 100 })];
  assert.deepEqual(ids(games, prefs({ length: { dir: 'longest', weight: 2 } })), [4, 1, 3, 2]);
  assert.deepEqual(ids(games, prefs({ length: { dir: 'shortest', weight: 2 } })), [3, 1, 4, 2]);
});

test('rating by critics, players and both; string NUMERIC and bad values', () => {
  const games = [
    g(1, { rating: '90.00', aggregated_rating: '40.00' }),
    g(2, { rating: '50.00', aggregated_rating: '95.50' }),
    g(3, { rating: null, aggregated_rating: null }),
    g(4, { rating: 'abc', aggregated_rating: NaN }),
    g(5, { rating: '70', aggregated_rating: null }),
  ];
  const r = (source) => prefs({ ...none, rating: { source, weight: 2 } });
  // critics: only 1 and 2 have data; the rest score 0 and keep current order (id order here)
  assert.deepEqual(ids(games, r('critics')), [2, 1, 3, 4, 5]);
  // players: 1 (90), 5 (70), 2 (50), then missing
  assert.deepEqual(ids(games, r('players')), [1, 5, 2, 3, 4]);
  // both: 1 = 65, 2 = 72.75, 5 = 70 (only players available)
  assert.deepEqual(ids(games, r('both')), [2, 5, 1, 3, 4]);
});

test('platform tier prefers playthrough platform over releases', () => {
  const games = [
    g(1, { releases: [{ platform: 'Switch' }], playthroughs: [{ platform: 'PC' }] }),
    g(2, { releases: [{ platform: 'Switch' }] }),
    g(3, { releases: JSON.stringify([{ platform: 'PS5' }]) }),
    g(4, { playthroughs: [{ platform: 'Switch' }] }),
  ];
  assert.deepEqual(getPlatforms(games[0]), ['PC']);
  assert.deepEqual(getPlatforms(games[2]), ['PS5']);
  assert.deepEqual(getPlatforms(g(9, { releases: '{bad' })), []);
  assert.deepEqual(ids(games, prefs({ ...none, platforms: ['Switch'] })), [2, 4, 1, 3]);
});

test('tag tier: backlog first, wishlist first, mixed', () => {
  const games = [g(1, { tag: 'wishlist' }), g(2), g(3, { tag: 'wishlist' }), g(4)];
  const cur = [1, 2, 3, 4];
  assert.deepEqual(ids(games, prefs({ ...none, tagFirst: 'backlog' }), cur), [2, 4, 1, 3]);
  assert.deepEqual(ids(games, prefs({ ...none, tagFirst: 'wishlist' }), cur), [1, 3, 2, 4]);
  assert.deepEqual(ids(games, prefs({ ...none, tagFirst: 'mixed' }), cur), [1, 2, 3, 4]);
});

test('release newer/older uses the earliest date; malformed dates are missing', () => {
  const games = [
    g(1, { releases: [{ date: '2010-05-01' }, { date: '2020-01-01' }] }),
    g(2, { releases: [{ date: '2018-03-03' }] }),
    g(3, { releases: [{ date: 'soon' }, { date: '2020-13-45' }] }),
    g(4),
    g(5, { releases: [{ date: '2022-02-02' }] }),
  ];
  const r = (dir) => prefs({ ...none, release: { dir, weight: 2 } });
  assert.deepEqual(ids(games, r('newer')), [5, 2, 1, 3, 4]);
  assert.deepEqual(ids(games, r('older')), [1, 2, 5, 3, 4]);
});

test('genre match', () => {
  const games = [g(1, { genres: ['RPG'] }), g(2, { genres: ['Puzzle', 'Indie'] }), g(3), g(4, { genres: ['Indie'] })];
  assert.deepEqual(ids(games, prefs({ ...none, genres: { selected: ['Indie'], weight: 1 } })), [2, 4, 1, 3]);
  // weight 0 or nothing selected: inactive
  assert.deepEqual(ids(games, prefs({ ...none, genres: { selected: ['Indie'], weight: 0 } })), [1, 2, 3, 4]);
});

test('weights combine criteria', () => {
  const games = [
    g(1, { time_to_beat: 5, aggregated_rating: '10' }),
    g(2, { time_to_beat: 50, aggregated_rating: '95' }),
  ];
  assert.deepEqual(ids(games, prefs({ rating: { source: 'critics', weight: 2 }, length: { dir: 'shortest', weight: 1 } })), [2, 1]);
  assert.deepEqual(ids(games, prefs({ rating: { source: 'critics', weight: 1 }, length: { dir: 'shortest', weight: 2 } })), [1, 2]);
});

test('deterministic: ties keep current order, repeat is stable, inputs not mutated', () => {
  const games = [g(3), g(1), g(2), g(7, { time_to_beat: 4 })];
  const cur = [2, 3, 1];
  const p = prefs({ length: { dir: 'shortest', weight: 2 } });
  const snapshot = JSON.stringify({ games, cur, p });
  const a = suggestOrder(games, p, cur);
  const b = suggestOrder(games, p, cur);
  assert.deepEqual(a, b);
  // 7 has data; 2,3,1 tie at 0 and keep current order
  assert.deepEqual(a.ids, [7, 2, 3, 1]);
  // feeding the result back changes nothing
  assert.deepEqual(ids(games, p, a.ids), a.ids);
  assert.equal(JSON.stringify({ games, cur, p }), snapshot);
  // games not in currentIds go after ranked ones, then by id
  assert.deepEqual(ids([g(9), g(5), g(4)], prefs(none), [4]), [4, 5, 9]);
});

test('reasons describe the match', () => {
  const games = [g(1, { time_to_beat: 12, aggregated_rating: '88', releases: [{ platform: 'Switch', date: '2019-01-01' }] })];
  const { reasons } = suggestOrder(games, prefs({
    rating: { source: 'critics', weight: 1 }, platforms: ['Switch'],
  }), []);
  assert.deepEqual(reasons[1], ['Switch', '12h', 'critics 88']);
});

test('optionsFor lists platforms, genres and coverage', () => {
  const o = optionsFor([
    g(1, { time_to_beat: 3, rating: '80', genres: ['RPG'], releases: [{ platform: 'PC', date: '2020-01-01' }] }),
    g(2, { aggregated_rating: '70', genres: ['RPG', 'Indie'], releases: [{ platform: 'PC' }, { platform: 'Switch' }] }),
    g(3, { playthroughs: [{ platform: 'Switch' }] }),
  ]);
  assert.deepEqual(o.platforms, ['PC', 'Switch']);
  assert.deepEqual(o.genres, ['RPG', 'Indie']);
  assert.deepEqual(o.coverage, { total: 3, ttb: 1, rating: 1, critic: 1, release: 1 });
});

test('diffOrders reports up, down, unchanged and new', () => {
  const d = diffOrders([1, 2, 3, 4], [3, 1, 2, 9, 4]);
  assert.deepEqual(d.rows, [
    { id: 3, from: 3, to: 1, delta: 2 },
    { id: 1, from: 1, to: 2, delta: -1 },
    { id: 2, from: 2, to: 3, delta: -1 },
    { id: 9, from: null, to: 4, delta: null },
    { id: 4, from: 4, to: 5, delta: -1 },
  ]);
  assert.equal(d.moved, 4);
  assert.equal(d.unchanged, 0);
  assert.equal(d.added, 1);
  const same = diffOrders([1, 2], [1, 2]);
  assert.deepEqual([same.moved, same.unchanged, same.added], [0, 2, 0]);
});

test('normalizePrefs: null, unknown keys and bad values give defaults', () => {
  assert.deepEqual(normalizePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs('x'), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs([]), DEFAULT_PREFS);
  assert.deepEqual(normalizePrefs({
    bogus: 1,
    length: { dir: 'sideways', weight: 7 },
    rating: { source: 'nope', weight: '2' },
    platforms: 'PC',
    tagFirst: 'x',
    release: null,
    genres: { selected: [1, 'RPG', 'RPG', ''], weight: 1 },
  }), { ...DEFAULT_PREFS, genres: { selected: ['RPG'], weight: 1 } });
  const good = { ...DEFAULT_PREFS, platforms: ['PC'], tagFirst: 'wishlist', length: { dir: 'longest', weight: 1 } };
  assert.deepEqual(normalizePrefs(good), good);
  assert.notEqual(normalizePrefs(null).platforms, DEFAULT_PREFS.platforms);
});

test('mergeSavedOrder: saved first, unknown dropped, new games by prefs', () => {
  const games = [g(1, { time_to_beat: 40 }), g(2, { time_to_beat: 10 }), g(3, { time_to_beat: 2 }), g(4, { time_to_beat: 20 })];
  const out = mergeSavedOrder(games, [4, 99, 1, 4], DEFAULT_PREFS);
  assert.deepEqual(out.map((x) => x.id), [4, 1, 3, 2]);
  assert.equal(out[0], games[3]);
  assert.deepEqual(mergeSavedOrder(games, [], DEFAULT_PREFS).map((x) => x.id), [3, 2, 4, 1]);
  assert.deepEqual(mergeSavedOrder(games, null, null).map((x) => x.id), [3, 2, 4, 1]);
});
