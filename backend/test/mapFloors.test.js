import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FLOORS, MAP_FLOOR_DDL, validateLayerInput, checkLayerMove, planFloorOrder,
} from '../src/mapFloors.js';

describe('validateLayerInput', () => {
  const ok = (body) => validateLayerInput(body);
  test('null and numeric parents are accepted', () => {
    assert.deepEqual(ok({ parent_map_id: null }), { ok: true, value: { parentId: null, position: undefined } });
    assert.deepEqual(ok({ parent_map_id: 7 }), { ok: true, value: { parentId: 7, position: undefined } });
  });
  test('bad parents are rejected', () => {
    for (const bad of [undefined, '7', 0, -1, 1.5, 2 ** 31, NaN, true, {}]) {
      assert.equal(ok({ parent_map_id: bad }).ok, false, String(bad));
    }
    assert.equal(ok({}).ok, false);
    assert.equal(typeof ok({}).error, 'string');
  });
  test('position bounds', () => {
    assert.equal(ok({ parent_map_id: 1, position: 0 }).value.position, 0);
    assert.equal(ok({ parent_map_id: 1, position: 50 }).value.position, 50);
    for (const bad of [-1, 51, 1.5, '1', null, NaN]) {
      assert.equal(ok({ parent_map_id: 1, position: bad }).ok, false, String(bad));
    }
  });
  test('unknown keys are ignored', () => {
    assert.deepEqual(ok({ parent_map_id: 3, extra: 1 }).value, { parentId: 3, position: undefined });
  });
  test('non-objects are errors', () => {
    for (const b of [[], null, undefined, 'x', 5]) assert.equal(ok(b).ok, false);
  });
});

describe('checkLayerMove', () => {
  const map = { id: 1, playthrough_id: 10, parent_map_id: null };
  const parent = { id: 2, playthrough_id: 10, parent_map_id: null };
  const base = { mapId: 1, map, parentId: 2, parent, mapHasFloors: false, parentFloorCount: 0 };
  const run = (o) => checkLayerMove({ ...base, ...o });

  test('valid move', () => assert.deepEqual(run({}), { ok: true }));
  test('missing map is 404 and wins over everything', () => {
    const r = run({ map: null, parentId: 1, parent: null });
    assert.deepEqual(r, { ok: false, status: 404, message: 'Map not found.' });
  });
  test('self parent is 400', () => {
    assert.deepEqual(run({ parentId: 1, parent: map }), { ok: false, status: 400, message: "A map can't be a floor of itself." });
  });
  test('unknown parent is 400', () => {
    assert.deepEqual(run({ parent: null }), { ok: false, status: 400, message: 'Unknown base map.' });
  });
  test('other playthrough is 400', () => {
    const r = run({ parent: { ...parent, playthrough_id: 11 } });
    assert.equal(r.status, 400);
    assert.equal(r.message, 'A floor must be in the same playthrough as its base map.');
  });
  test('parent that is a floor is 400', () => {
    const r = run({ parent: { ...parent, parent_map_id: 9 } });
    assert.deepEqual(r, { ok: false, status: 400, message: "That map is a floor, and floors can't have floors." });
  });
  test('map with floors cannot become a floor (409)', () => {
    assert.deepEqual(run({ mapHasFloors: true }), { ok: false, status: 409, message: 'This map has floors. Move them first.' });
  });
  test('detaching a map that has floors is allowed', () => {
    assert.deepEqual(run({ parentId: null, parent: null, mapHasFloors: true }), { ok: true });
  });
  test('cap: joining a full base is 409, staying in it is fine', () => {
    assert.equal(MAX_FLOORS, 50);
    const full = run({ parentFloorCount: 50 });
    assert.deepEqual(full, { ok: false, status: 409, message: 'A map can have at most 50 floors.' });
    assert.equal(run({ parentFloorCount: 49 }).ok, true);
    assert.equal(run({ map: { ...map, parent_map_id: 2 }, parentFloorCount: 50 }).ok, true);
  });
  test('check order: self before unknown parent, playthrough before depth, depth before floors', () => {
    assert.equal(run({ parentId: 1, parent: null }).message, "A map can't be a floor of itself.");
    assert.equal(run({ parent: { ...parent, playthrough_id: 11, parent_map_id: 9 } }).message,
      'A floor must be in the same playthrough as its base map.');
    assert.equal(run({ parent: { ...parent, parent_map_id: 9 }, mapHasFloors: true }).status, 400);
    assert.equal(run({ mapHasFloors: true, parentFloorCount: 50 }).message, 'This map has floors. Move them first.');
  });
});

describe('planFloorOrder', () => {
  test('append without position', () => assert.deepEqual(planFloorOrder([1, 2], 3), [1, 2, 3]));
  test('insert at 0, middle, past the end', () => {
    assert.deepEqual(planFloorOrder([1, 2], 3, 0), [3, 1, 2]);
    assert.deepEqual(planFloorOrder([1, 2], 3, 1), [1, 3, 2]);
    assert.deepEqual(planFloorOrder([1, 2], 3, 50), [1, 2, 3]);
  });
  test('keeps its place without position', () => {
    assert.deepEqual(planFloorOrder([1, 2, 3], 2), [1, 2, 3]);
    assert.deepEqual(planFloorOrder([1, 2, 3], 3), [1, 2, 3]);
  });
  test('moves within the list', () => {
    assert.deepEqual(planFloorOrder([1, 2, 3], 3, 0), [3, 1, 2]);
    assert.deepEqual(planFloorOrder([1, 2, 3], 1, 2), [2, 3, 1]);
    assert.deepEqual(planFloorOrder([1, 2, 3], 1, 99), [2, 3, 1]);
  });
  test('does not mutate its input', () => {
    const ids = [1, 2];
    planFloorOrder(ids, 3, 0);
    assert.deepEqual(ids, [1, 2]);
  });
});

test('MAP_FLOOR_DDL is a list of guarded statements', () => {
  assert.ok(Array.isArray(MAP_FLOOR_DDL) && MAP_FLOOR_DDL.length >= 4);
  for (const s of MAP_FLOOR_DDL) assert.ok(/IF NOT EXISTS/i.test(s), s);
});
