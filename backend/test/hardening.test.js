import test from 'node:test';
import assert from 'node:assert/strict';
import { currentSession, trustProxy } from '../src/sessionPolicy.js';
import { gameDirectory, quotaRemaining } from '../src/uploadPolicy.js';
import { refitPins } from '../src/refitPins.js';

test('only the configured direct peer is trusted, never another forwarded hop', () => {
  const proxy = '192.0.2.1';
  assert.equal(trustProxy('::ffff:192.0.2.1', 0, proxy), true);
  assert.equal(trustProxy(proxy, 0, proxy), true);
  assert.equal(trustProxy(proxy, 1, proxy), false);
  assert.equal(trustProxy('192.0.2.2', 0, proxy), false);
  assert.equal(trustProxy(proxy, 0, undefined), false);
});

test('deleted accounts, legacy cookies and earlier session versions fail closed', () => {
  const user = { id: 7, session_version: 1 };
  const claims = { id: 7, version: 1 };
  assert.equal(currentSession(claims, user), true);
  assert.equal(currentSession(claims, undefined), false);
  assert.equal(currentSession({ id: 7 }, user), false);
  assert.equal(currentSession({ ...claims, version: 0 }, user), false);
  assert.equal(currentSession({ ...claims, id: 8 }, user), false);
});

test('quota includes the pending file, honors zero and accepts pg bigint strings', () => {
  const user = { role: 'Normal User', storage_quota: '100' };
  assert.equal(quotaRemaining(user, '80', 20), null);
  assert.equal(quotaRemaining(user, '80', 21), 20);
  assert.equal(quotaRemaining(user, '101', 1), 0);
  assert.equal(quotaRemaining({ ...user, storage_quota: '0' }, '0', 1), 0);
  assert.equal(quotaRemaining({ ...user, role: 'Admin' }, '100', 1), null);
});

test('directory deletion requires a positive database id', () => {
  assert.equal(gameDirectory('/data/uploads', 8), '/data/uploads/games/8');
  for (const id of [null, 0, -2, 1.5, '8', '../9', '/tmp', Infinity]) {
    assert.equal(gameDirectory('/data/uploads', id), null);
  }
});

test('batch refit skips incomplete pins and keeps the last coordinates including zero', () => {
  const pin = { id: 1, x_percent: 5, y_percent: 5 };
  const last = { ...pin, id: '1', x_percent: 0 };
  assert.deepEqual(refitPins([null, pin, last, { id: 1, x_percent: 6 }]), [last]);
});
