import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteImageUrls, deleteUnusedImages } from '../src/attachmentCleanup.js';

test('note cleanup extracts note uploads from Markdown and HTML', () => {
  const a = '/uploads/games/1/notes/a.png';
  const b = '/uploads/games/23/notes/b.jpg';
  assert.deepEqual(noteImageUrls(`![a](${a}) <img src="${b}">`), [a, b]);
});

test('empty content, maps and icons produce no note cleanup candidates', () => {
  assert.deepEqual(noteImageUrls(null), []);
  assert.deepEqual(noteImageUrls('/uploads/games/1/maps/a.png /uploads/games/1/icons/b.png'), []);
});

test('no database query for a note or map without an image', async () => {
  assert.deepEqual(await deleteUnusedImages(assert.fail, 1, { urls: [] }), []);
  assert.deepEqual(await deleteUnusedImages(assert.fail, 1, { attachmentId: null }), []);
});
