// DB test for map floors: DDL, moves, rules, delete promotion and concurrency.
// Skipped unless TEST_DATABASE=grimoire_test. Uses its own `floors_test` schema (see helpers/testDb.js).
//   docker exec grimoire-db sh -c 'createdb -U "$POSTGRES_USER" grimoire_test'
//   (copy src/mapFloors.js and the test files into the backend container, then)
//   TEST_DATABASE=grimoire_test node --test test/mapFloorsDb.test.js
//   docker exec grimoire-db sh -c 'dropdb -U "$POSTGRES_USER" grimoire_test'
import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_FLOOR_DDL, MAX_FLOORS, moveMapLayer, selectLayout } from '../src/mapFloors.js';
import { openTestPool, skipReason, withTx } from './helpers/testDb.js';

describe('map floors (database)', { skip: skipReason() }, () => {
  let pool;
  const q = (text, params) => pool.query(text, params);
  const ids = {};
  const move = (userId, mapId, parentId, position) =>
    withTx(pool, (c) => moveMapLayer(c, { userId, mapId, parentId, position }));
  const row = async (id) => (await q('SELECT parent_map_id, layer_order FROM game_maps WHERE id = $1', [id])).rows[0];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function seed() {
    await q('TRUNCATE map_pins, game_maps, playthroughs, games, users RESTART IDENTITY CASCADE');
    ids.u1 = (await q(`INSERT INTO users(username) VALUES ('u1') RETURNING id`)).rows[0].id;
    ids.u2 = (await q(`INSERT INTO users(username) VALUES ('u2') RETURNING id`)).rows[0].id;
    const game = async (u) => (await q('INSERT INTO games(user_id) VALUES ($1) RETURNING id', [u])).rows[0].id;
    ids.g1 = await game(ids.u1);
    ids.g2 = await game(ids.u2);
    const pt = async (g, u) => (await q('INSERT INTO playthroughs(game_id,user_id) VALUES ($1,$2) RETURNING id', [g, u])).rows[0].id;
    ids.p1 = await pt(ids.g1, ids.u1);
    ids.p2 = await pt(ids.g1, ids.u1);
    ids.p3 = await pt(ids.g2, ids.u2);
    const map = async (name, g, p, u) =>
      (await q('INSERT INTO game_maps(name,game_id,playthrough_id,user_id) VALUES ($1,$2,$3,$4) RETURNING id', [name, g, p, u])).rows[0].id;
    ids.A = await map('A', ids.g1, ids.p1, ids.u1);
    ids.B = await map('B', ids.g1, ids.p1, ids.u1);
    ids.C = await map('C', ids.g1, ids.p1, ids.u1);
    ids.D = await map('D', ids.g1, ids.p1, ids.u1);
    ids.E = await map('E', ids.g1, ids.p2, ids.u1);
    ids.X = await map('X', ids.g2, ids.p3, ids.u2);
    await q(`INSERT INTO map_pins(map_id,label,x_percent,y_percent) VALUES ($1,'pb1',10,20),($1,'pb2',30,40),($2,'pc1',50,60)`, [ids.B, ids.C]);
  }

  before(async () => {
    pool = await openTestPool({ schema: 'floors_test' });
    await q(`CREATE TABLE users (id SERIAL PRIMARY KEY, username TEXT NOT NULL)`);
    await q(`CREATE TABLE games (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE)`);
    await q(`CREATE TABLE playthroughs (id SERIAL PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
             user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE)`);
    await q(`CREATE TABLE game_maps (id SERIAL PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
             playthrough_id INTEGER NOT NULL REFERENCES playthroughs(id) ON DELETE CASCADE,
             user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT 'm',
             updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await q(`CREATE TABLE map_pins (id SERIAL PRIMARY KEY, map_id INTEGER NOT NULL REFERENCES game_maps(id) ON DELETE CASCADE,
             x_percent FLOAT NOT NULL DEFAULT 0, y_percent FLOAT NOT NULL DEFAULT 0, label TEXT NOT NULL)`);
    // An "old build" insert happens before the migration.
    await q(`INSERT INTO users(username) VALUES ('old')`);
    await q(`INSERT INTO games(user_id) VALUES (1)`);
    await q(`INSERT INTO playthroughs(game_id,user_id) VALUES (1,1)`);
    await q(`INSERT INTO game_maps(game_id,playthrough_id,user_id) VALUES (1,1,1)`);
    for (const sql of MAP_FLOOR_DDL) await q(sql);
  });
  beforeEach(seed);
  after(async () => { if (pool) { await q('DROP SCHEMA IF EXISTS floors_test CASCADE'); await pool.end(); } });

  test('DDL runs twice; columns, constraint and index exist; old rows get defaults', async () => {
    for (const sql of MAP_FLOOR_DDL) await q(sql);
    const cols = (await q(`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'floors_test' AND table_name = 'game_maps'`)).rows.map((r) => r.column_name);
    assert.ok(cols.includes('parent_map_id') && cols.includes('layer_order'));
    assert.equal((await q(`SELECT 1 FROM pg_constraint WHERE conname = 'game_maps_parent_not_self'`)).rowCount, 1);
    assert.equal((await q(`SELECT 1 FROM pg_indexes WHERE schemaname = 'floors_test' AND indexname = 'game_maps_parent_idx'`)).rowCount, 1);
    // The row inserted before the DDL, and a row inserted without the new columns.
    const old = (await q('SELECT parent_map_id, layer_order FROM game_maps WHERE id = 1')).rows;
    assert.deepEqual(old, [{ parent_map_id: null, layer_order: 0 }]);
    await q(`INSERT INTO game_maps(game_id,playthrough_id,user_id) VALUES ($1,$2,$3)`, [ids.g1, ids.p1, ids.u1]);
    assert.deepEqual(await row(ids.X + 1), { parent_map_id: null, layer_order: 0 });
  });

  test('a map cannot be its own parent (CHECK)', async () => {
    await assert.rejects(q('UPDATE game_maps SET parent_map_id = id WHERE id = $1', [ids.A]), /game_maps_parent_not_self/);
  });

  test('attach appends, reorders, keeps order, and detach renumbers', async () => {
    let r = await move(ids.u1, ids.B, ids.A);
    assert.equal(r.status, 200);
    assert.deepEqual(await row(ids.B), { parent_map_id: ids.A, layer_order: 1 });
    await move(ids.u1, ids.C, ids.A);
    assert.deepEqual(await row(ids.C), { parent_map_id: ids.A, layer_order: 2 });
    await move(ids.u1, ids.C, ids.A, 0);
    assert.equal((await row(ids.C)).layer_order, 1);
    assert.equal((await row(ids.B)).layer_order, 2);
    await move(ids.u1, ids.B, ids.A);   // same base, no position: keeps its place
    assert.equal((await row(ids.B)).layer_order, 2);
    assert.equal((await row(ids.C)).layer_order, 1);
    r = await move(ids.u1, ids.B, null);
    assert.equal(r.status, 200);
    assert.deepEqual(await row(ids.B), { parent_map_id: null, layer_order: 0 });
    assert.equal((await row(ids.C)).layer_order, 1);
    assert.equal((await move(ids.u1, ids.B, null)).status, 200);   // already standalone: no-op
  });

  test('moving to another base renumbers both bases', async () => {
    await move(ids.u1, ids.B, ids.A);
    await move(ids.u1, ids.C, ids.A);
    await move(ids.u1, ids.B, ids.D);
    assert.deepEqual(await row(ids.B), { parent_map_id: ids.D, layer_order: 1 });
    assert.deepEqual(await row(ids.C), { parent_map_id: ids.A, layer_order: 1 });
  });

  test('the layout is limited to the playthrough and user; updated_at is untouched', async () => {
    const before = (await q('SELECT updated_at FROM game_maps WHERE id = $1', [ids.B])).rows[0].updated_at;
    const r = await move(ids.u1, ids.B, ids.A);
    assert.deepEqual(r.body.maps.map((m) => m.id), [ids.A, ids.B, ids.C, ids.D]);
    assert.deepEqual(r.body.maps.find((m) => m.id === ids.B), { id: ids.B, parent_map_id: ids.A, layer_order: 1 });
    assert.deepEqual((await selectLayout(pool, { userId: ids.u1, playthroughId: ids.p2 })).map((m) => m.id), [ids.E]);
    assert.deepEqual(await selectLayout(pool, { userId: ids.u2, playthroughId: ids.p1 }), []);
    const after = (await q('SELECT updated_at FROM game_maps WHERE id = $1', [ids.B])).rows[0].updated_at;
    assert.equal(+before, +after);
  });

  test('rules: one level, same playthrough, ownership, self', async () => {
    await move(ids.u1, ids.B, ids.A);
    assert.equal((await move(ids.u1, ids.C, ids.B)).status, 400);       // parent is a floor
    assert.equal((await move(ids.u1, ids.A, ids.D)).status, 409);       // A has floors
    assert.equal((await move(ids.u1, ids.E, ids.A)).status, 400);       // other playthrough
    assert.equal((await move(ids.u1, ids.C, ids.X)).status, 400);       // other user's base
    assert.equal((await move(ids.u1, ids.C, ids.X)).body.message, 'Unknown base map.');
    assert.equal((await move(ids.u1, ids.X, ids.A)).status, 404);       // other user's map
    assert.equal((await move(ids.u1, ids.C, ids.C)).status, 400);       // itself
    assert.equal((await move(ids.u1, 999999, ids.A)).status, 404);
    assert.equal((await move(ids.u1, ids.A, null)).status, 200);        // detaching a base with floors is fine
    assert.deepEqual(await row(ids.B), { parent_map_id: ids.A, layer_order: 1 });
  });

  test('50-floor cap: the 51st is 409, reordering inside a full base is fine', async () => {
    const floors = [];
    for (let i = 0; i < MAX_FLOORS; i++) {
      floors.push((await q('INSERT INTO game_maps(name,game_id,playthrough_id,user_id,parent_map_id,layer_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [`f${i}`, ids.g1, ids.p1, ids.u1, ids.A, i + 1])).rows[0].id);
    }
    const r = await move(ids.u1, ids.B, ids.A);
    assert.equal(r.status, 409);
    assert.equal(await (async () => (await row(ids.B)).parent_map_id)(), null);
    assert.equal((await move(ids.u1, floors[49], ids.A, 0)).status, 200);
    assert.equal((await row(floors[49])).layer_order, 1);
    assert.equal((await row(floors[0])).layer_order, 2);
  });

  test('deleting a base promotes its floors and moves no pins', async () => {
    await move(ids.u1, ids.B, ids.A);
    await move(ids.u1, ids.C, ids.A);
    const pinsBefore = (await q('SELECT map_id, label, x_percent, y_percent FROM map_pins ORDER BY id')).rows;
    await q('DELETE FROM game_maps WHERE id = $1', [ids.A]);
    assert.equal((await row(ids.B)).parent_map_id, null);
    assert.equal((await row(ids.C)).parent_map_id, null);
    const pinsAfter = (await q('SELECT map_id, label, x_percent, y_percent FROM map_pins ORDER BY id')).rows;
    assert.deepEqual(pinsAfter, pinsBefore);
    const joined = (await q(`SELECT p.label FROM map_pins p JOIN game_maps m ON m.id = p.map_id
      WHERE m.game_id = $1 AND m.user_id = $2 ORDER BY p.id`, [ids.g1, ids.u1])).rows.map((r) => r.label);
    assert.deepEqual(joined, ['pb1', 'pb2', 'pc1']);
    // Deleting a whole playthrough with a region in it still works.
    await move(ids.u1, ids.D, null);
    await q('DELETE FROM playthroughs WHERE id = $1', [ids.p1]);
  });

  describe('two concurrent clients', () => {
    async function race(firstMove, secondMove) {
      const c1 = await pool.connect();
      const c2 = await pool.connect();
      try {
        await c1.query('BEGIN');
        await c2.query('BEGIN');
        const r1 = await moveMapLayer(c1, firstMove);
        assert.equal(r1.status, 200);
        let settled = false;
        const p2 = moveMapLayer(c2, secondMove).then((r) => { settled = true; return r; });
        await sleep(300);
        assert.equal(settled, false, 'second client should block on the row locks');
        await c1.query('COMMIT');
        const r2 = await p2;
        await c2.query('ROLLBACK');
        return r2;
      } finally {
        await c1.query('ROLLBACK').catch(() => {});
        c1.release(); c2.release();
      }
    }

    test('B under A held, then A under D: 409 (A has floors)', async () => {
      const r = await race({ userId: ids.u1, mapId: ids.B, parentId: ids.A },
        { userId: ids.u1, mapId: ids.A, parentId: ids.D });
      assert.equal(r.status, 409);
      assert.equal(r.body.message, 'This map has floors. Move them first.');
      assert.equal((await row(ids.A)).parent_map_id, null);
    });

    test('C under D held, then D under A: 409 (D has floors), so no chain forms', async () => {
      const r = await race({ userId: ids.u1, mapId: ids.C, parentId: ids.D },
        { userId: ids.u1, mapId: ids.D, parentId: ids.A });
      assert.equal(r.status, 409);
      assert.equal((await row(ids.D)).parent_map_id, null);
      assert.equal((await row(ids.C)).parent_map_id, ids.D);
    });

    test('a lost race on the same map is 409', async () => {
      // Client 1 moves B under A and holds; client 2 planned to detach B from its old base D.
      await move(ids.u1, ids.B, ids.D);
      const r = await race({ userId: ids.u1, mapId: ids.B, parentId: ids.A },
        { userId: ids.u1, mapId: ids.B, parentId: null });
      // Client 2 read parent D before the lock; after the lock B's parent is A.
      assert.equal(r.status, 409);
      assert.equal(r.body.message, 'The map layout changed. Reload and try again.');
    });
  });
});
