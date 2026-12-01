import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  percentToLatLng, latLngToPercent, imageBounds,
  scaleToZoom, zoomToScale, minZoomPercentToZoom, clampZoom, fitZoom, minZoomFor, MAX_ZOOM,
  frameBounds, parseCameraHash, encodeCamera,
  cameraKey, legacyCameraKey, parseCameraStore, parseLegacyCameraStore,
  legacyCameraToCenter, resolveStoredCamera,
} from '../src/utils/mapGeo.mjs';

const size = { w: 2000, h: 1000 };
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('percent → LatLng puts y on lat and x on lng, in image px', () => {
  assert.deepEqual(percentToLatLng(50, 50, size), [500, 1000]);
  assert.deepEqual(percentToLatLng(0, 0, size), [0, 0]);
  assert.deepEqual(percentToLatLng(100, 100, size), [1000, 2000]);
});

test('corners map onto the image bounds', () => {
  const [[s, w], [n, e]] = imageBounds(size);
  assert.deepEqual(percentToLatLng(0, 0, size), [s, w]);
  assert.deepEqual(percentToLatLng(100, 100, size), [n, e]);
});

test('percent ⇄ LatLng round-trips', () => {
  for (const [x, y] of [[0, 0], [12.34, 87.6], [99.99, 0.01], [50, 50]]) {
    const [lat, lng] = percentToLatLng(x, y, size);
    const p = latLngToPercent(lat, lng, size);
    near(p.x, x); near(p.y, y);
  }
});

test('latLngToPercent clamps only when asked', () => {
  assert.deepEqual(latLngToPercent(-100, 2400, size), { x: 120, y: -10 });
  assert.deepEqual(latLngToPercent(-100, 2400, size, { clamp: true }), { x: 100, y: 0 });
});

test('zoom ⇄ scale', () => {
  assert.equal(scaleToZoom(1), 0);
  assert.equal(zoomToScale(Math.log2(8)), 8);
  assert.equal(zoomToScale(MAX_ZOOM), 8);
  near(zoomToScale(scaleToZoom(0.37)), 0.37);
  assert.equal(clampZoom(5, -2, 3), 3);
  assert.equal(clampZoom(-9, -2, 3), -2);
});

test('minZoom percent → zoom; 0 or junk means always shown', () => {
  assert.equal(minZoomPercentToZoom(200), 1);
  assert.equal(minZoomPercentToZoom(100), 0);
  assert.equal(minZoomPercentToZoom(50), -1);
  assert.equal(minZoomPercentToZoom(0), -Infinity);
  assert.equal(minZoomPercentToZoom(undefined), -Infinity);
  assert.equal(minZoomPercentToZoom('x'), -Infinity);
});

test('fitZoom / minZoomFor', () => {
  // 2000x1000 into 1232x532 with 16 px padding: min(1200/2000, 500/1000) = 0.5
  assert.equal(fitZoom({ w: 1232, h: 532 }, size, 16), -1);
  assert.equal(minZoomFor({ w: 1232, h: 532 }, size, 16), -2);
  // Fractional fits round down to a whole level.
  near(fitZoom({ w: 200, h: 900 }, size, 16), Math.log2(168 / 2000));
  assert.equal(minZoomFor({ w: 200, h: 900 }, size, 16), -5);
  // A tiny image never pushes the minimum above the maximum.
  assert.equal(minZoomFor({ w: 1000, h: 1000 }, { w: 10, h: 10 }, 16), MAX_ZOOM);
  // No room yet → null.
  assert.equal(fitZoom({ w: 20, h: 500 }, size, 16), null);
  assert.equal(minZoomFor({ w: 0, h: 0 }, size, 16), null);
});

test('frameBounds: bbox of several pins', () => {
  const b = frameBounds([{ x_percent: 10, y_percent: 10 }, { x_percent: 60, y_percent: 70 }], size);
  assert.deepEqual(b, [[100, 200], [700, 1200]]);
});

test('frameBounds: one pin gets the 15% floor about its centre', () => {
  const [[y0, x0], [y1, x1]] = frameBounds([{ x_percent: 50, y_percent: 50 }], size);
  near(x1 - x0, 300); near(y1 - y0, 150);
  near((x0 + x1) / 2, 1000); near((y0 + y1) / 2, 500);
  assert.equal(frameBounds([], size), null);
});

test('camera hash round-trips with the old precision', () => {
  const c = { x: 12.345, y: 67.891, scale: 1.23456 };
  const h = encodeCamera(c);
  assert.equal(h, '#12.35,67.89,1.235');
  assert.deepEqual(parseCameraHash(h), { x: 12.35, y: 67.89, scale: 1.235 });
});

test('old deep-link hashes parse verbatim', () => {
  assert.deepEqual(parseCameraHash('#48.20,31.07,0.512'), { x: 48.2, y: 31.07, scale: 0.512 });
  assert.deepEqual(parseCameraHash('-3.5,104.00,2'), { x: -3.5, y: 104, scale: 2 });
  assert.equal(parseCameraHash('#1,2'), null);
  assert.equal(parseCameraHash('#a,b,c'), null);
  assert.equal(parseCameraHash('#1,2,0'), null);
  assert.equal(parseCameraHash(''), null);
  assert.equal(parseCameraHash(undefined), null);
});

test('storage keys', () => {
  assert.equal(cameraKey(7), 'grimoire:mapCam:7');
  assert.equal(legacyCameraKey(7), 'grimoire:mapView:7');
});

test('legacyCameraToCenter matches useMapView.centerPercent', () => {
  // useMapView: x% = ((vpW/2 - v.x) / v.scale / natW) * 100
  const vp = { w: 1200, h: 800 };
  for (const cam of [{ x: 0, y: 0, scale: 1 }, { x: -340, y: 120, scale: 0.42 }, { x: 600, y: 400, scale: 3 }]) {
    const c = legacyCameraToCenter(cam, vp, size);
    near(c.cx, ((vp.w / 2 - cam.x) / cam.scale / size.w) * 100);
    near(c.cy, ((vp.h / 2 - cam.y) / cam.scale / size.h) * 100);
    assert.equal(c.scale, cam.scale);
  }
  // A camera that fitted the image centred puts the centre at 50,50.
  const s = 0.5;
  const fitted = { x: (1200 - 2000 * s) / 2, y: (800 - 1000 * s) / 2, scale: s };
  const c = legacyCameraToCenter(fitted, vp, size);
  near(c.cx, 50); near(c.cy, 50);
});

test('camera stores drop malformed entries', () => {
  const store = parseCameraStore(JSON.stringify({
    1: { cx: 10, cy: 20, scale: 1 }, 2: null, 3: { w: 5, h: 5 }, 4: { cx: 1, cy: 1, scale: 0 },
  }));
  assert.deepEqual(store, { 1: { cx: 10, cy: 20, scale: 1 }, 2: null });
  assert.deepEqual(parseCameraStore('not json'), {});
  assert.deepEqual(parseCameraStore('[1,2]'), {});
  assert.deepEqual(parseCameraStore(null), {});
  // Old store: also retires the { w, h } records of the resize-era viewer.
  assert.deepEqual(parseLegacyCameraStore(JSON.stringify({
    1: { x: 1, y: 2, scale: 0.5 }, 2: { w: 10, h: 10 }, 3: null,
  })), { 1: { x: 1, y: 2, scale: 0.5 } });
});

test('resolveStoredCamera: new store, null = fit, legacy fallback', () => {
  const vp = { w: 1200, h: 800 };
  const legacyStore = { 5: { x: 100, y: 50, scale: 0.5 }, 6: { x: 0, y: 0, scale: 1 } };
  const store = { 5: { cx: 1, cy: 2, scale: 3 }, 6: null };
  // The new entry wins over the old one.
  assert.deepEqual(resolveStoredCamera({ store, legacyStore, mapId: 5, viewport: vp, size }),
    { cx: 1, cy: 2, scale: 3 });
  // An explicit null (image replaced) means fit, never the old camera.
  assert.equal(resolveStoredCamera({ store, legacyStore, mapId: 6, viewport: vp, size }), null);
  // Missing from the new store → converted from the old one.
  assert.deepEqual(resolveStoredCamera({ store: {}, legacyStore, mapId: 5, viewport: vp, size }),
    legacyCameraToCenter(legacyStore[5], vp, size));
  // Nothing stored, or no geometry to convert with → fit.
  assert.equal(resolveStoredCamera({ store: {}, legacyStore, mapId: 9, viewport: vp, size }), null);
  assert.equal(resolveStoredCamera({ store: {}, legacyStore, mapId: 5, viewport: { w: 0, h: 0 }, size }), null);
});
