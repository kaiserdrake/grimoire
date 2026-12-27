import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTERS, cardStatus, filterChips, gameCategories, isDefaultFilters,
} from '../src/utils/libraryView.mjs';

const KEYS = ['playing', 'backlog', 'wishlist', 'favorite', 'completed', 'pend', 'dropped', 'other'];
const game = (id, tag, ...statuses) => ({ id, tag, playthroughs: statuses.map((status) => ({ status })) });

test('a game matches its playthrough statuses and its tag', () => {
  assert.deepEqual(gameCategories(game(1, 'favorite', 'completed', 'playing')), ['playing', 'completed', 'favorite']);
  assert.deepEqual(gameCategories(game(2, 'dropped', 'dropped')), ['dropped']);
  assert.deepEqual(gameCategories(game(3, null)), ['other']);
});

test('the card badge prefers the most current playthrough over the tag', () => {
  assert.equal(cardStatus(game(1, 'favorite', 'completed', 'playing')), 'playing');
  assert.equal(cardStatus(game(2, null, 'completed', 'pend')), 'pend');
  assert.equal(cardStatus(game(3, 'wishlist')), 'wishlist');
  assert.equal(cardStatus(game(4, null)), null);
});

test('default filters are recognised in any order', () => {
  assert.equal(isDefaultFilters([...DEFAULT_FILTERS].reverse()), true);
  assert.equal(isDefaultFilters(KEYS), false);
});

test('mostly on: chips name the hidden categories and count only hidden games', () => {
  const games = [game(1, 'backlog'), game(2, 'backlog', 'playing'), game(3, 'dropped'), game(4, null)];
  const shown = [games[1], games[3]];
  assert.deepEqual(filterChips({ keys: KEYS, active: DEFAULT_FILTERS, games, shown }), {
    mode: 'hidden',
    chips: [{ key: 'backlog', count: 1 }, { key: 'dropped', count: 1 }],
  });
});

test('mostly off: chips name what is shown', () => {
  assert.deepEqual(filterChips({ keys: KEYS, active: ['pend', 'playing'], games: [], shown: [] }), {
    mode: 'only',
    chips: ['playing', 'pend'],
  });
});
