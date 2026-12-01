import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkUploadBuffer, finalizeUploadedFile, UPLOAD_MAX_DIMENSION } from '../src/uploadSniff.js';

const PNG_1x1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
function pngOf(w, h) {
  const b = Buffer.from(PNG_1x1);
  b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}
const GIF_1x1 = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.from([1, 0, 1, 0, 0, 0, 0])]);
// Minimal JPEG: SOI, SOF0 (8-bit, 2x3), EOI
const JPEG_2x3 = Buffer.from('ffd8ffc0000b080003000201011100ffd9', 'hex');
// WebP VP8X, 4x5 (canvas minus one, 24-bit LE)
const WEBP_4x5 = Buffer.concat([
  Buffer.from('RIFF', 'ascii'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8X', 'ascii'),
  Buffer.from([10, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([3, 0, 0, 4, 0, 0]),
]);

describe('checkUploadBuffer', () => {
  test('accepts PNG, GIF, JPEG and WebP with the sniffed type', () => {
    assert.deepEqual(checkUploadBuffer(PNG_1x1), { ok: true, mime: 'image/png', ext: '.png' });
    assert.deepEqual(checkUploadBuffer(GIF_1x1), { ok: true, mime: 'image/gif', ext: '.gif' });
    assert.deepEqual(checkUploadBuffer(JPEG_2x3), { ok: true, mime: 'image/jpeg', ext: '.jpg' });
    assert.deepEqual(checkUploadBuffer(WEBP_4x5), { ok: true, mime: 'image/webp', ext: '.webp' });
  });

  const rejected = {
    html: Buffer.from('<!doctype html><script>alert(1)</script>'),
    svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    bmp: Buffer.concat([Buffer.from('BM', 'ascii'), Buffer.alloc(60)]),
    'png signature then html': Buffer.concat([PNG_1x1.subarray(0, 8), Buffer.from('<html>')]),
    empty: Buffer.alloc(0),
    garbage: Buffer.from('not an image at all'),
  };
  for (const [name, buf] of Object.entries(rejected)) {
    test(`rejects ${name} with 415`, () => {
      const r = checkUploadBuffer(buf);
      assert.equal(r.ok, false);
      assert.equal(r.status, 415);
    });
  }

  test('rejects non-buffers', () => {
    assert.equal(checkUploadBuffer('x').ok, false);
    assert.equal(checkUploadBuffer(null).ok, false);
  });

  test('rejects zero or oversize dimensions', () => {
    assert.equal(checkUploadBuffer(pngOf(0, 10)).ok, false);
    assert.equal(checkUploadBuffer(pngOf(UPLOAD_MAX_DIMENSION + 1, 10)).ok, false);
    assert.equal(checkUploadBuffer(pngOf(UPLOAD_MAX_DIMENSION, UPLOAD_MAX_DIMENSION)).ok, true);
  });
});

describe('finalizeUploadedFile', () => {
  async function tmpFile(name, buf) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'upl-'));
    const p = path.join(dir, name);
    await fs.writeFile(p, buf);
    return { dir, p };
  }

  test('renames a disguised file to the sniffed extension', async () => {
    const { dir, p } = await tmpFile('abc.html', PNG_1x1);
    const r = await finalizeUploadedFile(p);
    assert.equal(r.ok, true);
    assert.equal(r.mime, 'image/png');
    assert.equal(r.filename, 'abc.png');
    assert.equal(r.filePath, path.join(dir, 'abc.png'));
    await assert.rejects(fs.access(p));
    await fs.access(r.filePath);
    await fs.rm(dir, { recursive: true });
  });

  test('keeps the name when the extension is already right', async () => {
    const { dir, p } = await tmpFile('abc.jpg', JPEG_2x3);
    const r = await finalizeUploadedFile(p);
    assert.equal(r.filename, 'abc.jpg');
    await fs.access(p);
    await fs.rm(dir, { recursive: true });
  });

  test('deletes a rejected file', async () => {
    const { dir, p } = await tmpFile('evil.png', Buffer.from('<html><script>x</script></html>'));
    const r = await finalizeUploadedFile(p);
    assert.equal(r.ok, false);
    assert.equal(r.status, 415);
    await assert.rejects(fs.access(p));
    await fs.rm(dir, { recursive: true });
  });

  test('a missing file is a 400, not a throw', async () => {
    const r = await finalizeUploadedFile(path.join(os.tmpdir(), 'does-not-exist-upl.png'));
    assert.deepEqual([r.ok, r.status], [false, 400]);
  });
});
