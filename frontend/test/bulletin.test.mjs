import test from 'node:test';
import assert from 'node:assert/strict';
import { bulletinPostId } from '../src/utils/bulletin.mjs';

test('opens the numeric post from a shared bulletin link', () => {
  const url = new URL('https://example.com/#bulletin-42');
  assert.equal(bulletinPostId(url.hash), 42);
});

test('ignores unrelated fragments and invalid post ids', () => {
  for (const hash of ['', '#12,34,2', '#heading', '#bulletin-42-more', '#bulletin-0', '#bulletin-9007199254740993']) {
    assert.equal(bulletinPostId(hash), null, hash);
  }
});
