import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ICON_MAX_BYTES, ICON_MAX_DIM, EXT_BY_MIME, checkIconImage } from '../src/uploadCheck.js';

// Minimal header-only image buffers (the sniffer reads dimensions from headers).
function png(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b, 0);
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}
function gif(w, h) {
  const b = Buffer.alloc(13);
  b.write('GIF89a', 0, 'ascii'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8);
  return b;
}
function jpeg(w, h) {
  const b = Buffer.alloc(24);
  Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]).copy(b, 0);
  b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9);
  return b;
}
function webpVp8x(w, h) {
  const b = Buffer.alloc(34);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(26, 4); b.write('WEBPVP8X', 8, 'ascii');
  b.writeUInt32LE(10, 16); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
  return b;
}
function webpLossy(w, h) {
  const b = Buffer.alloc(34);
  b.write('RIFF', 0, 'ascii'); b.write('WEBPVP8 ', 8, 'ascii');
  Buffer.from([0x9d, 0x01, 0x2a]).copy(b, 23);
  b.writeUInt16LE(w, 26); b.writeUInt16LE(h, 28);
  return b;
}

describe('constants', () => {
  test('limits and extensions', () => {
    assert.equal(ICON_MAX_BYTES, 2 * 1024 * 1024);
    assert.equal(ICON_MAX_DIM, 2048);
    assert.deepEqual(EXT_BY_MIME, {
      'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp',
    });
  });
});

describe('checkIconImage accepts', () => {
  const cases = [
    ['png', png(32, 16), 'image/png', '.png', 32, 16],
    ['jpeg', jpeg(40, 20), 'image/jpeg', '.jpg', 40, 20],
    ['gif', gif(8, 9), 'image/gif', '.gif', 8, 9],
    ['webp VP8X', webpVp8x(64, 48), 'image/webp', '.webp', 64, 48],
    ['webp VP8', webpLossy(30, 31), 'image/webp', '.webp', 30, 31],
    ['png at max dim', png(2048, 2048), 'image/png', '.png', 2048, 2048],
    ['png 1x1', png(1, 1), 'image/png', '.png', 1, 1],
  ];
  for (const [name, buf, mime, ext, width, height] of cases) {
    test(name, () => {
      assert.deepEqual(checkIconImage(buf), { ok: true, mime, ext, width, height });
    });
  }
});

describe('checkIconImage rejects', () => {
  const type415 = [
    ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')],
    ['xml-prefixed svg', Buffer.from('<?xml version="1.0"?><svg></svg>')],
    ['html', Buffer.from('<!doctype html><html><script>alert(1)</script></html>')],
    ['bmp', Buffer.concat([Buffer.from('BM'), Buffer.alloc(60)])],
    ['garbage', Buffer.from('not an image at all, just some text')],
    ['empty', Buffer.alloc(0)],
    ['truncated png', png(10, 10).subarray(0, 12)],
    ['truncated gif', gif(10, 10).subarray(0, 8)],
    ['truncated jpeg', jpeg(10, 10).subarray(0, 4)],
    ['truncated webp', webpVp8x(10, 10).subarray(0, 20)],
    ['png header then html', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('<html></html>')])],
  ];
  for (const [name, buf] of type415) {
    test(`${name} -> 415`, () => {
      const r = checkIconImage(buf);
      assert.equal(r.ok, false);
      assert.equal(r.status, 415);
      assert.match(r.message, /PNG, JPEG, GIF or WebP/);
    });
  }

  test('oversize bytes -> 413', () => {
    const r = checkIconImage(Buffer.concat([png(10, 10), Buffer.alloc(ICON_MAX_BYTES)]));
    assert.equal(r.ok, false);
    assert.equal(r.status, 413);
  });
  test('exactly max bytes is allowed', () => {
    const b = Buffer.alloc(ICON_MAX_BYTES); png(10, 10).copy(b);
    assert.equal(checkIconImage(b).ok, true);
  });
  test('oversize dimensions -> 415', () => {
    for (const buf of [png(4096, 10), png(10, 2049), gif(3000, 3000), jpeg(2049, 5), webpVp8x(5000, 5)]) {
      const r = checkIconImage(buf);
      assert.equal(r.ok, false);
      assert.equal(r.status, 415);
      assert.match(r.message, /2048/);
    }
  });
  test('zero dimensions -> 415', () => {
    for (const buf of [png(0, 0), png(0, 5), gif(5, 0), jpeg(0, 0)]) {
      const r = checkIconImage(buf);
      assert.equal(r.ok, false);
      assert.equal(r.status, 415);
    }
  });
  test('non-buffer input -> 415', () => {
    assert.equal(checkIconImage(null).status, 415);
    assert.equal(checkIconImage('<svg/>').status, 415);
  });
});
