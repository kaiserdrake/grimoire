import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMapBlock, formatMapBlock, embedCamera, mapDeepLink, retargetMapBlock, formatBuildBlock, parseBuildBlock, retargetBuildBlock,
} from '../src/utils/embedBlocks.mjs';

test('parses every key', () => {
  assert.deepEqual(parseMapBlock('id: 12\nview: 45,30,1.5\npin: 88\nheight: 260'),
    { id: 12, cam: { x: 45, y: 30, scale: 1.5 }, frame: null, pin: 88, height: 260 });
});

test('accepts the shorthands, spaces and CRLF', () => {
  assert.equal(parseMapBlock('12').id, 12);
  assert.equal(parseMapBlock('  ID : 12 \r\n').id, 12);
  assert.deepEqual(parseMapBlock('id: 1\r\nview: 45, 30, 1.5\r\n').cam, { x: 45, y: 30, scale: 1.5 });
});

test('bad values fall back', () => {
  assert.deepEqual(parseMapBlock('id: abc\nview: 1,2,0\npin: -3\nheight: tall'),
    { id: null, cam: null, frame: null, pin: null, height: 240 });
  assert.equal(parseMapBlock('').id, null);
  assert.equal(parseMapBlock('id: 0').id, null);
});

test('rejects ids the database cannot hold', () => {
  assert.equal(parseMapBlock('id: 2147483647').id, 2147483647);
  assert.equal(parseMapBlock('id: 2147483648').id, null);
  assert.equal(parseMapBlock('99999999999').id, null);
  assert.equal(parseMapBlock('id: 1\npin: 2147483648').pin, null);
});

test('clamps the height', () => {
  assert.equal(parseMapBlock('id: 1\nheight: 20').height, 180);
  assert.equal(parseMapBlock('id: 1\nheight: 9000px').height, 480);
});

test('formats a block that parses back', () => {
  assert.equal(formatMapBlock({ id: 3 }), '```map\nid: 3\n```');
  assert.equal(formatMapBlock({ id: 3, cam: { x: 10, y: 20.5, scale: 2 } }),
    '```map\nid: 3\nview: 10.00,20.50,2.000\n```');
});

test('reads and writes the frame and pin of a choice', () => {
  const cam = { x: 10, y: 20, scale: 2 };
  const block = formatMapBlock({ id: 3, cam, frame: { w: 560, h: 240 } });
  assert.equal(block, '```map\nid: 3\nview: 10.00,20.00,2.000\nframe: 560x240\n```');
  assert.deepEqual(parseMapBlock('id: 3\nframe: 560x240').frame, { w: 560, h: 240 });
  assert.equal(parseMapBlock('frame: 0x240').frame, null);
  assert.equal(parseMapBlock('frame: wide').frame, null);
  assert.equal(formatMapBlock({ id: 3, pin: 8 }), '```map\nid: 3\npin: 8\n```');
});

test('view wins over the pin, and without either the map is fitted', () => {
  const cam = { x: 10, y: 20, scale: 2 };
  const point = { x_percent: 70, y_percent: 80 };
  const viewport = { w: 400, h: 240 };
  const size = { w: 4000, h: 3000 };
  assert.deepEqual(embedCamera({ cam, point, viewport, size }), cam);
  assert.equal(embedCamera({ viewport, size }), null);
});

test('centres on a pin, closer than the whole map', () => {
  const point = { x_percent: 70, y_percent: 80 };
  const viewport = { w: 400, h: 240 };
  // Large image: the minimum scale applies.
  assert.deepEqual(embedCamera({ point, viewport, size: { w: 4000, h: 3000 } }), { x: 70, y: 80, scale: 0.5 });
  // Small image: three times the fit; tiny image: capped.
  assert.equal(embedCamera({ point, viewport, size: { w: 500, h: 300 } }).scale, 2);
  assert.equal(embedCamera({ point, viewport, size: { w: 800, h: 480 } }).scale, 1.5);
  assert.equal(embedCamera({ point, viewport: { w: 0, h: 0 }, size: { w: 800, h: 480 } }), null);
});

test('keeps a framed area visible in a box of another size', () => {
  const cam = { x: 10, y: 20, scale: 2 };
  const frame = { w: 560, h: 240 };
  assert.equal(embedCamera({ cam, frame, viewport: { w: 280, h: 240 } }).scale, 1);
  assert.equal(embedCamera({ cam, frame, viewport: { w: 900, h: 240 } }).scale, 2);
  assert.equal(embedCamera({ cam, frame: null, viewport: { w: 280, h: 240 } }).scale, 2);
});

test('builds the Map page deep link', () => {
  assert.equal(mapDeepLink({ gameId: 1, ptId: 2, mapId: 3 }), '/game/1/2/map?map=3');
  assert.equal(mapDeepLink({ gameId: 1, ptId: 2, mapId: 3, pin: 4, cam: { x: 45, y: 30, scale: 1.5 } }),
    '/game/1/2/map?map=3&pin=4#45.00,30.00,1.500');
});

test('retargets a block, dropping the old view and pin', () => {
  const md = 'a\n\n```map\nid: 12\nview: 1,2,3\npin: 8\nheight: 300\n```\n\nb';
  assert.equal(retargetMapBlock(md, 3, 8, { id: 7 }), 'a\n\n```map\nid: 7\nheight: 300\n```\n\nb');
});

test('retargets inside quotes and lists, empty and unclosed blocks', () => {
  assert.equal(retargetMapBlock('> ```map\n> 12\n> ```', 1, 3, { id: 7 }), '> ```map\n> id: 7\n> ```');
  assert.equal(retargetMapBlock('- ```map\n  id: 1\n  ```', 1, 3, { id: 7 }), '- ```map\n  id: 7\n  ```');
  assert.equal(retargetMapBlock('```map\n```', 1, 2, { id: 7 }), '```map\nid: 7\n```');
  assert.equal(retargetMapBlock('```map\nid: 1', 1, 2, { id: 7 }), '```map\nid: 7');
});

test('changes the focus of a block, keeping its height', () => {
  const md = '```map\nid: 12\npin: 8\nheight: 300\n```';
  assert.equal(retargetMapBlock(md, 1, 5, { id: 12, cam: { x: 1, y: 2, scale: 3 }, frame: { w: 500, h: 300 } }),
    '```map\nid: 12\nview: 1.00,2.00,3.000\nframe: 500x300\nheight: 300\n```');
});

test('refuses lines that are not a map fence', () => {
  assert.equal(retargetMapBlock('```tier\nS: \n```', 1, 3, { id: 7 }), null);
  assert.equal(retargetMapBlock('x', 5, 6, { id: 7 }), null);
});

test('build block: id line or bare number', () => {
  assert.deepEqual(parseBuildBlock('id: 7'), { id: 7 });
  assert.deepEqual(parseBuildBlock('  7  '), { id: 7 });
  assert.deepEqual(parseBuildBlock('ID:12\n'), { id: 12 });
  for (const bad of ['', 'id: 0', 'id: -1', 'id: seven', 'id: 99999999999', 'name: x']) {
    assert.deepEqual(parseBuildBlock(bad), { id: null }, bad);
  }
});

test('build block: format and retarget, keeping quote indentation', () => {
  assert.equal(formatBuildBlock(7), '```build\nid: 7\n```');
  const note = 'a\n> ```build\n> id: 7\n> ```\nb';
  assert.equal(retargetBuildBlock(note, 2, 4, 9), 'a\n> ```build\n> id: 9\n> ```\nb');
  assert.equal(retargetBuildBlock('```build\n```', 1, 2, 9), '```build\nid: 9\n```');
  assert.equal(retargetBuildBlock('```build\nid: 1', 1, 2, 9), '```build\nid: 9');
  assert.equal(retargetBuildBlock('```map\nid: 1\n```', 1, 3, 9), null);
});
