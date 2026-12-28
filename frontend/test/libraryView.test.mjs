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

test('chips name what is shown, in menu order, however many filters are on', () => {
  assert.deepEqual(filterChips({ keys: KEYS, active: DEFAULT_FILTERS }),
    ['playing', 'wishlist', 'favorite', 'completed', 'pend', 'other']);
  assert.deepEqual(filterChips({ keys: KEYS, active: ['pend', 'playing'] }), ['playing', 'pend']);
});
