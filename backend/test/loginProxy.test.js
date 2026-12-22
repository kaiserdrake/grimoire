import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { limitIp, limitAccountIp, slowAccount } from '../src/loginLimits.js';
import { loginDelay, trustProxy } from '../src/sessionPolicy.js';

const app = express();
const proxy = '192.0.2.10';
app.set('trust proxy', (peer, hop) => trustProxy(peer, hop, proxy));

function loginKey(remoteAddress, forwarded) {
  const req = Object.create(app.request);
  req.connection = { remoteAddress };
  req.headers = { 'x-forwarded-for': forwarded };
  return ipKeyGenerator(req.ip);
}

test('Express ignores forwarded addresses from direct clients', () => {
  assert.equal(loginKey('::ffff:192.0.2.20', '192.0.2.30'), '192.0.2.20');
});

test('NPM clients keep distinct keys and cannot choose a key with an XFF prefix', () => {
  const first = loginKey(proxy, '192.0.2.20');
  assert.equal(first, '192.0.2.20');
  assert.equal(loginKey(proxy, '192.0.2.99, 192.0.2.20'), first);
  assert.notEqual(loginKey(proxy, '192.0.2.21'), first);
});

test('failures from one IP cannot prevent verification from another IP', async () => {
  const attempt = (ip) => new Promise((resolve, reject) => {
    const req = { ip, loginUser: { id: 55 }, app };
    const res = new EventEmitter();
    res.append = res.setHeader = () => {};
    res.status = code => { res.statusCode = code; return res; };
    res.send = () => { res.emit('finish'); resolve(res.statusCode); };
    const steps = [limitIp, limitAccountIp, slowAccount];
    const next = err => {
      if (err) return reject(err);
      const step = steps.shift();
      if (step) return step(req, res, next);
      // Reached password verification.
      res.status(401).send();
    };
    next();
  });
  for (let i = 0; i < 10; i++) assert.equal(await attempt('192.0.2.20'), 401);
  assert.equal(await attempt('192.0.2.20'), 429);
  assert.equal(await attempt('192.0.2.21'), 401);
});

test('distributed guessing adds a bounded delay', () => {
  assert.equal(loginDelay(10), 0);
  assert.equal(loginDelay(11), 250);
  assert.equal(loginDelay(10000), 3000);
});
