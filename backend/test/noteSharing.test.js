import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { canReadNote, matchesShareKey } from '../src/noteSharing.js';

const note = { user_id: 7, share_token: randomUUID() };

test('only the owner can read without a valid note token', () => {
  assert.equal(canReadNote(note, 7), true);
  assert.equal(canReadNote(note, 7, 'wrong'), true);
  assert.equal(canReadNote(note, 8), false);
  assert.equal(canReadNote(note, null), false);
  assert.equal(canReadNote(undefined, 7, note.share_token), false);
});

test('a shared token grants access only to its note', () => {
  for (const viewer of [null, 8]) {
    assert.equal(canReadNote(note, viewer, note.share_token), true);
    assert.equal(canReadNote(note, viewer, randomUUID()), false);
  }
});

test('share keys require an exact match and reject malformed query values', () => {
  const key = randomUUID();
  assert.equal(matchesShareKey(key, key), true);
  assert.equal(matchesShareKey(undefined, undefined), false);
  for (const value of [undefined, null, '', [key], { key }, randomUUID(), key + 'x', 'é'.repeat(36)]) {
    assert.equal(matchesShareKey(key, value), false);
  }
});

test('rotation invalidates the old link while preserving owner access', () => {
  const rotated = { ...note, share_token: randomUUID() };
  assert.equal(canReadNote(rotated, null, note.share_token), false);
  assert.equal(canReadNote(rotated, null, rotated.share_token), true);
  assert.equal(canReadNote(rotated, note.user_id), true);
  const oldKey = randomUUID();
  const newKey = randomUUID();
  assert.equal(matchesShareKey(newKey, oldKey), false);
  assert.equal(matchesShareKey(newKey, newKey), true);
});
