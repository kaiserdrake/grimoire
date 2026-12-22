import { test } from 'node:test';
import assert from 'node:assert/strict';
import { igdbPostOptions, timeToBeatHours } from '../src/igdb.js';

test('IGDB requests keep each user’s client ID paired with their token', () => {
  const body = 'fields game_id, normally; where game_id = (42); limit 1;';
  const first = igdbPostOptions('client-a', 'token-a', body);
  const second = igdbPostOptions('client-b', 'token-b', body);

  assert.deepEqual(first, {
    method: 'POST',
    headers: {
      'Client-ID': 'client-a',
      'Authorization': 'Bearer token-a',
      'Content-Type': 'text/plain',
    },
    body,
  });
  assert.equal(second.headers['Client-ID'], 'client-b');
  assert.equal(second.headers.Authorization, 'Bearer token-b');
});

test('time to beat rounds seconds to hours by game ID and preserves missing estimates', () => {
  assert.deepEqual(timeToBeatHours([
    { game_id: 42, normally: 5400 },
    { game_id: 13, normally: 3700 },
    { game_id: 22, normally: 0 },
    { game_id: 17 },
  ]), { 42: 2, 13: 1, 22: null, 17: null });
  assert.deepEqual(timeToBeatHours([]), {});
});
