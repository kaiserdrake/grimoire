import test from 'node:test';
import assert from 'node:assert/strict';
import { toSessionItems, buildMonthBuckets, monthLabel } from '../src/app/calendar/periods.mjs';

const d = (y, m, day) => new Date(y, m - 1, day);
const TODAY = d(2026, 12, 27);

const session = (id, start_date, end_date, extra = {}) => ({
  id, game_id: id, game_title: `Game ${id}`, status: 'completed', start_date, end_date, ...extra,
});
const items = (sessions, from = d(2026, 1, 1), to = d(2026, 12, 31), options = {}) =>
  toSessionItems(sessions, from, to, { today: TODAY, ...options });
const ids = (bucket) => bucket.entries.map((e) => e.session.id);

test('toSessionItems keeps overlapping sessions, clamps them and ends ongoing ones today', () => {
  const out = items([
    session(1, '2025-11-20', '2026-01-03'),
    session(2, '2024-01-01', '2024-02-01'),
    session(3, '2026-12-20', null, { status: 'playing' }),
    session(4, null, null),
  ]);
  assert.deepEqual(out.map((i) => i.session.id), [1, 3]);
  assert.deepEqual(out[0].start, d(2025, 11, 20));
  assert.deepEqual(out[0].clampedStart, d(2026, 1, 1));
  assert.equal(out[0].days, 45);
  assert.equal(out[1].ongoing, true);
  assert.deepEqual(out[1].end, TODAY);
  assert.equal(out[1].days, 8);
});

test('toSessionItems hides filtered statuses, treats unknown ones as pended and never ends before the start', () => {
  const sessions = [
    session(1, '2026-03-01', '2026-03-02', { status: 'dropped' }),
    session(2, '2026-03-01', '2026-03-02', { status: 'weird' }),
    session(3, '2026-12-30', null, { status: 'playing' }),
  ];
  const out = items(sessions, undefined, undefined, { hidden: ['dropped'] });
  assert.deepEqual(out.map((i) => [i.session.id, i.status]), [[2, 'pend'], [3, 'playing']]);
  assert.deepEqual(out[1].end, d(2026, 12, 30));
  assert.equal(out[1].days, 1);
});

test('buildMonthBuckets lists a spanning game in every month, newest first, and skips empty months', () => {
  const buckets = buildMonthBuckets(items([
    session(1, '2026-01-30', '2026-03-02'),
    session(2, '2026-02-10', '2026-02-12'),
    session(3, '2026-06-01', '2026-06-01'),
  ]));
  assert.deepEqual(buckets.map((b) => b.key), ['2026-06', '2026-03', '2026-02', '2026-01']);
  assert.deepEqual(ids(buckets[2]), [2, 1]);
  assert.equal(buckets[2].label, 'Feb 2026');
});

test('buildMonthBuckets crosses year ends and stays inside the range', () => {
  const buckets = buildMonthBuckets(items(
    [session(1, '2024-05-01', '2026-02-10')],
    d(2025, 11, 1),
    d(2026, 1, 31),
  ));
  assert.deepEqual(buckets.map((b) => b.key), ['2026-01', '2025-12', '2025-11']);
});

test('buildMonthBuckets counts a resumed game once but keeps both sessions', () => {
  const [bucket] = buildMonthBuckets(items([
    session(1, '2026-04-01', '2026-04-05', { game_id: 7 }),
    session(2, '2026-04-20', '2026-04-25', { game_id: 7 }),
  ]));
  assert.equal(bucket.entries.length, 2);
  assert.equal(bucket.gameCount, 1);
});

test('buildMonthBuckets sorts by play date (reordering months) or by release date (within months)', () => {
  const list = items([
    session(1, '2026-01-05', '2026-02-20', { game_releases: [{ date: '2026-01-01' }] }),
    session(2, '2026-02-01', '2026-02-02', { game_releases: [{ date: '1998-01-01' }] }),
    session(3, '2026-02-03', '2026-02-04', { game_releases: null }),
  ]);

  const played = buildMonthBuckets(list, { sortKey: 'played', sortDir: 'asc' });
  assert.deepEqual(played.map((b) => b.key), ['2026-01', '2026-02']);
  assert.deepEqual(ids(played[1]), [1, 2, 3]);

  const newest = buildMonthBuckets(list, { sortKey: 'release', sortDir: 'desc' });
  assert.deepEqual(newest.map((b) => b.key), ['2026-02', '2026-01']);
  assert.deepEqual(ids(newest[0]), [1, 2, 3]);

  const oldest = buildMonthBuckets(list, { sortKey: 'release', sortDir: 'asc' });
  assert.deepEqual(oldest.map((b) => b.key), ['2026-02', '2026-01']);
  assert.deepEqual(ids(oldest[0]), [3, 2, 1]);
});

test('monthLabel formats a bucket key', () => {
  assert.equal(monthLabel('2026-03'), 'Mar 2026');
});
