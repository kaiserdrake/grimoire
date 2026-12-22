import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncDraft } from '../src/utils/drafts.mjs';

test('takes the server value on first load', () => {
  assert.equal(syncDraft('', undefined, 'saved'), 'saved');
});

test('follows server changes while the draft is clean', () => {
  assert.equal(syncDraft('old', 'old', 'new'), 'new');
});

test('keeps unsaved edits', () => {
  assert.equal(syncDraft('typing', 'old', 'new'), 'typing');
  assert.equal(syncDraft('', 'old', 'old'), '');
});
