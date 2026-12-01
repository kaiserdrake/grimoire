import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMapTree, regionDate, regionOf, adjacentFloor, aspectMatches, carryCamera,
  regionPins, mapLabels, hasFloors, floorCandidates, effectiveScope,
  applyLayout, promoteFloorsOf, countUnfound,
} from '../src/utils/mapFloors.mjs';

const m = (id, name, parent = null, order = 0, extra = {}) =>
  ({ id, name, parent_map_id: parent, layer_order: order, ...extra });
const ids = (list) => list.map(x => x.id);

test('buildMapTree nests floors by (layer_order, id) and keeps base input order', () => {
  const maps = [m(5, 'B'), m(1, 'A'), m(9, 'f9', 1, 1), m(3, 'f3', 1, 1), m(7, 'f7', 1, 0), m(8, 'g', 5)];
  const t = buildMapTree(maps);
  assert.deepEqual(t.map(n => n.map.id), [5, 1]);
  assert.deepEqual(ids(t[1].floors), [7, 3, 9]); // order 0 first, then tie by id
  assert.deepEqual(ids(t[0].floors), [8]);
});

test('buildMapTree: invalid links become bases, every map once', () => {
  const maps = [
    m(1, 'self', 1), m(2, 'orphan', 99), m(3, 'base'), m(4, 'floor', 3),
    m(5, 'grandchild', 4), // parent is a floor
    m(6, 'a', 7), m(7, 'b', 6), // cycle
  ];
  const t = buildMapTree(maps);
  const seen = [...ids(t.map(n => n.map)), ...t.flatMap(n => ids(n.floors))].sort((a, b) => a - b);
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ids(t.find(n => n.map.id === 3).floors), [4]);
  assert.ok(t.some(n => n.map.id === 5));
  assert.ok(t.some(n => n.map.id === 6) && t.some(n => n.map.id === 7));
});

test('buildMapTree: empty and missing list', () => {
  assert.deepEqual(buildMapTree([]), []);
  assert.deepEqual(buildMapTree(undefined), []);
});

test('regionDate takes the latest of base and floors, falling back to created_at', () => {
  const node = { map: m(1, 'a', null, 0, { updated_at: '2026-01-01T00:00:00Z' }), floors: [
    m(2, 'b', 1, 0, { created_at: '2026-03-01T00:00:00Z' }),
    m(3, 'c', 1, 1, { updated_at: '2026-02-01T00:00:00Z', created_at: '2026-09-01T00:00:00Z' }),
  ] };
  assert.equal(regionDate(node), '2026-03-01T00:00:00Z');
  assert.equal(regionDate({ map: m(1, 'a'), floors: [] }), null);
});

test('regionOf: standalone, base, floor, unknown', () => {
  const maps = [m(1, 'A'), m(2, 'f2', 1, 1), m(3, 'f3', 1, 0), m(4, 'solo')];
  assert.deepEqual(ids(regionOf(4, maps).members), [4]);
  assert.deepEqual(ids(regionOf(1, maps).members), [1, 3, 2]);
  const r = regionOf(2, maps);
  assert.equal(r.base.id, 1);
  assert.deepEqual(ids(r.members), [1, 3, 2]);
  assert.equal(regionOf(99, maps), null);
});

test('a floor whose base is missing is standalone', () => {
  const maps = [m(2, 'f', 99)];
  assert.deepEqual(ids(regionOf(2, maps).members), [2]);
  assert.equal(mapLabels({ 1: maps }).get(2), 'f');
});

test('adjacentFloor: no wrap at the ends, standalone, unknown', () => {
  const r = regionOf(1, [m(1, 'A'), m(2, 'f2', 1, 0), m(3, 'f3', 1, 1)]);
  assert.equal(adjacentFloor(r, 1, -1), null);
  assert.equal(adjacentFloor(r, 1, 1).id, 2);
  assert.equal(adjacentFloor(r, 2, -1).id, 1);
  assert.equal(adjacentFloor(r, 3, 1), null);
  assert.equal(adjacentFloor(r, 99, 1), null);
  assert.equal(adjacentFloor(null, 1, 1), null);
  const solo = regionOf(4, [m(4, 'x')]);
  assert.equal(adjacentFloor(solo, 4, 1), null);
  assert.equal(adjacentFloor(solo, 4, -1), null);
});

test('hasFloors and floorCandidates', () => {
  const maps = [m(1, 'A'), m(2, 'f', 1), m(3, 'B'), m(4, 'C'), m(5, 'D', 99)];
  assert.equal(hasFloors(1, maps), true);
  assert.equal(hasFloors(3, maps), false);
  assert.equal(hasFloors(2, maps), false);
  assert.deepEqual(floorCandidates(maps[0], maps), []); // has floors
  assert.deepEqual(ids(floorCandidates(maps[1], maps)), [3, 4, 5]); // not itself/floors/current base
  assert.deepEqual(ids(floorCandidates(maps[2], maps)), [1, 4, 5]); // standalone: not itself
  assert.deepEqual(floorCandidates(null, maps), []);
});

test('aspectMatches: equal, exactly 1%, just over, bad sizes', () => {
  assert.equal(aspectMatches({ w: 100, h: 100 }, { w: 200, h: 200 }), true);
  assert.equal(aspectMatches({ w: 101, h: 100 }, { w: 100, h: 100 }), true);
  assert.equal(aspectMatches({ w: 99, h: 100 }, { w: 100, h: 100 }), true);
  assert.equal(aspectMatches({ w: 1011, h: 1000 }, { w: 1000, h: 1000 }), false);
  assert.equal(aspectMatches({ w: 100, h: 100 }, { w: 1011, h: 1000 }), false);
  assert.equal(aspectMatches({ w: 0, h: 100 }, { w: 100, h: 100 }), false);
  assert.equal(aspectMatches({ w: 100, h: 0 }, { w: 100, h: 100 }), false);
  assert.equal(aspectMatches(null, { w: 100, h: 100 }), false);
  assert.equal(aspectMatches({ w: 100, h: 100 }, undefined), false);
  assert.equal(aspectMatches({ w: 102, h: 100 }, { w: 100, h: 100 }, 0.05), true);
});

test('carryCamera: identity, resolution scaling, mismatch', () => {
  const v = { x: 30, y: 40, scale: 2 };
  assert.deepEqual(carryCamera(v, { w: 1000, h: 500 }, { w: 1000, h: 500 }), { cx: 30, cy: 40, scale: 2 });
  assert.deepEqual(carryCamera(v, { w: 1000, h: 500 }, { w: 2000, h: 1000 }), { cx: 30, cy: 40, scale: 1 });
  assert.deepEqual(carryCamera(v, { w: 2000, h: 1000 }, { w: 1000, h: 500 }), { cx: 30, cy: 40, scale: 4 });
  assert.equal(carryCamera(v, { w: 1000, h: 500 }, { w: 1000, h: 1000 }), null);
  assert.equal(carryCamera(v, null, { w: 1, h: 1 }), null);
  assert.equal(carryCamera(null, { w: 1, h: 1 }, { w: 1, h: 1 }), null);
});

test('regionPins gathers member pins in region order', () => {
  const r = regionOf(1, [m(1, 'A'), m(2, 'f', 1), m(3, 'solo')]);
  const pins = { 1: [{ id: 'a' }], 2: [{ id: 'b' }, { id: 'c' }], 3: [{ id: 'z' }] };
  assert.deepEqual(regionPins(r, pins).map(p => p.id), ['a', 'b', 'c']);
  assert.deepEqual(regionPins(r, {}), []);
  assert.deepEqual(regionPins(null, pins), []);
});

test('mapLabels: Base > Floor, bases and invalid links use the name, spans playthroughs', () => {
  const labels = mapLabels({
    1: [m(1, 'Tower'), m(2, 'Cellar', 1), m(3, 'Lost', 99), m(4, 'Deep', 2)],
    2: [m(10, 'Other')],
  });
  assert.equal(labels.get(1), 'Tower');
  assert.equal(labels.get(2), 'Tower › Cellar');
  assert.equal(labels.get(3), 'Lost');
  assert.equal(labels.get(4), 'Deep');
  assert.equal(labels.get(10), 'Other');
  assert.equal(mapLabels({ 1: [m(1, 'T'), m(2, 'C', 1)] }, ' / ').get(2), 'T / C');
});

test('effectiveScope', () => {
  assert.equal(effectiveScope('region', 1), 'map');
  assert.equal(effectiveScope('region', 0), 'map');
  assert.equal(effectiveScope('region', 2), 'region');
  assert.equal(effectiveScope('pt', 1), 'pt');
  assert.equal(effectiveScope('map', 1), 'map');
});

test('applyLayout merges only the two fields and ignores unknown ids', () => {
  const orig = { 1: [m(1, 'A', null, 0, { x: 1 }), m(2, 'B', null, 0)], 2: [m(3, 'C')] };
  const out = applyLayout(orig, [{ id: 2, parent_map_id: 1, layer_order: 4, name: 'ignored' }, { id: 77, parent_map_id: 1, layer_order: 1 }]);
  assert.deepEqual(out[1][1], m(2, 'B', 1, 4));
  assert.strictEqual(out[1][0], orig[1][0]);
  assert.deepEqual(out[2], orig[2]);
  assert.equal(orig[1][1].parent_map_id, null); // input not mutated
  assert.notStrictEqual(out, orig);
});

test('promoteFloorsOf detaches the floors and counts them, removing nothing', () => {
  const orig = { 1: [m(1, 'A'), m(2, 'f', 1), m(3, 'g', 1), m(4, 'h', 9)], 2: [m(5, 'z')] };
  const { next, promoted } = promoteFloorsOf(orig, 1);
  assert.equal(promoted, 2);
  assert.equal(next[1].length, 4);
  assert.deepEqual(next[1].map(x => x.parent_map_id), [null, null, null, 9]);
  assert.equal(orig[1][1].parent_map_id, 1);
  assert.equal(promoteFloorsOf(orig, 5).promoted, 0);
});

test('countUnfound counts unfound pins of trackable types', () => {
  const pins = [
    { legendKey: 'a', found: false }, { legendKey: 'a', found: true },
    { legendKey: 'b', found: false }, { legendKey: 'a' },
  ];
  assert.equal(countUnfound(pins, new Set(['a'])), 2);
  assert.equal(countUnfound(pins, new Set()), 0);
  assert.equal(countUnfound([], new Set(['a'])), 0);
});
