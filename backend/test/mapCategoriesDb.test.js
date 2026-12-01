// DB test for the map category schema, backfill, reconcile, restyle and adopt.
// Skipped unless TEST_DATABASE is set. Refuses to run on anything but `grimoire_test`.
//   docker exec grimoire-db sh -c 'createdb -U "$POSTGRES_USER" grimoire_test'
//   (copy the files into the backend container, then)
//   TEST_DATABASE=grimoire_test node --test test/mapCategoriesDb.test.js
//   docker exec grimoire-db sh -c 'dropdb -U "$POSTGRES_USER" grimoire_test'
// Connection settings come from DB_HOST / POSTGRES_USER / POSTGRES_PASSWORD (backend container env).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_CATEGORY_DDL, backfillMapCategories, reconcileCategoryStyles, restyleCategoryPins,
  adoptUncategorisedPins, selectCategories, styleString, STYLE_SQL,
} from '../src/mapCategories.js';

const DB_NAME = process.env.TEST_DATABASE;
const REQUIRED_NAME = 'grimoire_test';

if (DB_NAME !== undefined && DB_NAME !== REQUIRED_NAME) {
  throw new Error(`Refusing to run: TEST_DATABASE must be "${REQUIRED_NAME}", got "${DB_NAME}".`);
}

describe('map categories (database)', { skip: DB_NAME ? false : 'TEST_DATABASE not set' }, () => {
  let pool;
  const q = (text, params) => pool.query(text, params);
  const tx = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  };
  const ids = {};
  const settingsSnapshot = async () =>
    (await q('SELECT user_id, key, value::text AS v FROM user_settings ORDER BY user_id, key')).rows;
  const catId = async (label) => (await q('SELECT id FROM map_categories WHERE label = $1', [label])).rows[0]?.id;
  const pinCat = async (label) => (await q('SELECT category_id, color FROM map_pins WHERE label = $1', [label])).rows[0];
  const count = async (t) => Number((await q(`SELECT COUNT(*) AS n FROM ${t}`)).rows[0].n);

  before(async () => {
    const { default: pg } = await import('pg');   // lazy: a skipped run needs no node_modules
    pool = new pg.Pool({
      user: process.env.POSTGRES_USER,
      host: process.env.DB_HOST,
      password: process.env.POSTGRES_PASSWORD,
      port: Number(process.env.DB_PORT || 5432),
      database: DB_NAME,
    });
    const cur = (await q('SELECT current_database() AS d')).rows[0].d;
    assert.equal(cur, REQUIRED_NAME, 'connected to the wrong database');

    await q(`DROP TABLE IF EXISTS map_pins, game_maps, map_categories, game_attachments, user_settings,
             games, users, app_migrations CASCADE`);
    await q(`CREATE TABLE users (id SERIAL PRIMARY KEY, username TEXT NOT NULL)`);
    await q(`CREATE TABLE games (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL DEFAULT 'g')`);
    await q(`CREATE TABLE user_settings (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
             key TEXT NOT NULL, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(user_id, key))`);
    await q(`CREATE TABLE game_attachments (id SERIAL PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
             user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, set_type TEXT NOT NULL, url TEXT NOT NULL)`);
    await q(`CREATE TABLE game_maps (id SERIAL PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
             user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT 'm')`);
    await q(`CREATE TABLE map_pins (id SERIAL PRIMARY KEY, map_id INTEGER NOT NULL REFERENCES game_maps(id) ON DELETE CASCADE,
             x_percent FLOAT NOT NULL DEFAULT 0, y_percent FLOAT NOT NULL DEFAULT 0, label TEXT NOT NULL,
             color TEXT NOT NULL DEFAULT 'blue', found BOOLEAN NOT NULL DEFAULT false,
             created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);

    ids.u1 = (await q(`INSERT INTO users(username) VALUES ('u1') RETURNING id`)).rows[0].id;
    ids.u2 = (await q(`INSERT INTO users(username) VALUES ('u2') RETURNING id`)).rows[0].id;
    const game = async (u) => (await q('INSERT INTO games(user_id) VALUES ($1) RETURNING id', [u])).rows[0].id;
    ids.g1 = await game(ids.u1);
    ids.g2 = await game(ids.u1);
    ids.g3 = await game(ids.u2);
    const map = async (g, u) => (await q('INSERT INTO game_maps(game_id,user_id) VALUES ($1,$2) RETURNING id', [g, u])).rows[0].id;
    ids.m1 = await map(ids.g1, ids.u1);
    ids.m2 = await map(ids.g1, ids.u1);
    ids.m3 = await map(ids.g3, ids.u2);
    const pin = (m, label, color, found = false) =>
      q('INSERT INTO map_pins(map_id,label,color,found) VALUES ($1,$2,$3,$4)', [m, label, color, found]);
    await pin(ids.m1, 'p-red-a', 'red:treasure', true);
    await pin(ids.m1, 'p-red-b', 'red:treasure');
    await pin(ids.m1, 'p-green', 'green:quest');
    await pin(ids.m1, 'p-bare', 'blue');
    await pin(ids.m1, 'p-blue-loc', 'blue:location');
    await pin(ids.m2, 'p-red-c', 'red:treasure');
    await pin(ids.m3, 'p-u2-blue-loc', 'blue:location');

    const set = (u, key, value) =>
      q('INSERT INTO user_settings(user_id,key,value) VALUES ($1,$2,$3::jsonb)', [u, key, JSON.stringify(value)]);
    await set(ids.u1, `map_defaults_${ids.g1}`, [
      { label: 'Chest', category: 'Loot', color: 'red', icon: 'treasure', trackable: true, minZoom: 150.4 },
      { label: 'Chest B', color: 'red', icon: 'treasure' },          // duplicate style
      { label: 'Bad colour', color: 'pink', icon: 'treasure' },      // skipped
      { label: '   ', color: 'blue', icon: 'quest' },                // skipped
      { label: 'Str', color: 'green', icon: 'quest', trackable: 'yes' },
      { label: 'Camp', color: 'blue', icon: 'location' },
    ]);
    await set(ids.u1, `map_defaults_${ids.g2}`, { not: 'an array' });
    await set(ids.u1, `map_defaults_${ids.g3}`, [{ label: 'Stolen', color: 'blue', icon: 'location' }]); // other user's game
    await set(ids.u1, 'map_defaults_99999999', [{ label: 'Ghost', color: 'blue', icon: 'location' }]);  // no such game
    await set(ids.u1, `map_hidden_types_${ids.g1}`, ['red:treasure']);
    await set(ids.u2, `map_defaults_${ids.g3}`, [{ label: 'Town', color: 'blue', icon: 'location' }]);
  });

  after(async () => { if (pool) await pool.end(); });

  const runDdl = async () => { for (const s of MAP_CATEGORY_DDL) await q(s); };

  test('DDL runs twice without error', async () => {
    await runDdl();
    await runDdl();
    const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name='map_pins' AND column_name='category_id'`)).rows;
    assert.equal(cols.length, 1);
    const idx = (await q(`SELECT indexname FROM pg_indexes WHERE indexname IN
      ('map_categories_user_game_idx','map_pins_map_id_idx','map_pins_category_id_idx','game_maps_user_game_idx')`)).rows;
    assert.equal(idx.length, 4);
  });

  test('CHECK constraints reject bad shapes', async () => {
    const ins = (label, color, icon) => q(
      'INSERT INTO map_categories(user_id,game_id,label,color,icon) VALUES ($1,$2,$3,$4,$5)', [ids.u1, ids.g1, label, color, icon]);
    await assert.rejects(ins('', 'blue', 'location'));
    await assert.rejects(ins('x', 'Blue', 'location'));
    await assert.rejects(ins('x', 'blue', 'att:0'));
    await assert.rejects(ins('x', 'blue', 'ATT:1'));
    await assert.rejects(ins('x', 'blue', 'att:1234567890'));
    await assert.rejects(q('INSERT INTO map_categories(user_id,game_id,label,min_zoom) VALUES ($1,$2,$3,801)', [ids.u1, ids.g1, 'x']));
  });

  test('backfill creates types, links pins, leaves settings untouched; second run is a no-op', async () => {
    const before = await settingsSnapshot();
    const r1 = await tx((c) => backfillMapCategories(c));
    assert.deepEqual(r1, { skipped: false, categories: 5, pinsLinked: 6, entriesSkipped: 2 });
    const cats = (await q('SELECT label, sort_order, trackable, min_zoom, group_name FROM map_categories WHERE user_id=$1 ORDER BY sort_order', [ids.u1])).rows;
    assert.deepEqual(cats.map((c) => [c.label, c.sort_order]), [['Chest', 1], ['Chest B', 2], ['Str', 3], ['Camp', 4]]);
    assert.equal(cats[0].trackable, true);
    assert.equal(cats[0].min_zoom, 150);
    assert.equal(cats[0].group_name, 'Loot');
    assert.equal(cats[2].trackable, false);   // "yes" is not a boolean

    const snapCats = await count('map_categories');
    const snapLinked = await count('map_pins WHERE category_id IS NOT NULL');
    const r2 = await tx((c) => backfillMapCategories(c));
    assert.deepEqual(r2, { skipped: true });
    assert.equal(await count('map_categories'), snapCats);
    assert.equal(await count('map_pins WHERE category_id IS NOT NULL'), snapLinked);
    assert.equal(snapCats, 5);
    assert.equal(snapLinked, 6);
    assert.deepEqual(await settingsSnapshot(), before);
    assert.equal(await count('app_migrations'), 1);
  });

  test('collisions link to the lowest id, bare colours stay unlinked, nothing crosses users', async () => {
    const chest = await catId('Chest');
    for (const l of ['p-red-a', 'p-red-b', 'p-red-c']) assert.equal((await pinCat(l)).category_id, chest, l);
    assert.equal((await pinCat('p-green')).category_id, await catId('Str'));
    assert.equal((await pinCat('p-blue-loc')).category_id, await catId('Camp'));
    assert.equal((await pinCat('p-bare')).category_id, null);
    assert.equal((await pinCat('p-bare')).color, 'blue');
    assert.equal((await pinCat('p-u2-blue-loc')).category_id, await catId('Town'));
    assert.equal(await catId('Stolen'), undefined);
    assert.equal(await catId('Ghost'), undefined);
    const wrong = await count(`map_categories c JOIN games g ON g.id=c.game_id WHERE g.user_id <> c.user_id`);
    assert.equal(wrong, 0);
  });

  test('every linked pin satisfies the colour invariant', async () => {
    const bad = await count(`map_pins p JOIN map_categories c ON c.id=p.category_id WHERE p.color IS DISTINCT FROM (${STYLE_SQL('c')})`);
    assert.equal(bad, 0);
  });

  test('retry after a lost marker creates no duplicates; only games without types are filled', async () => {
    await q('DELETE FROM app_migrations');
    const r = await tx((c) => backfillMapCategories(c));
    assert.deepEqual(r, { skipped: false, categories: 0, pinsLinked: 0, entriesSkipped: 0 });
    assert.equal(await count('map_categories'), 5);

    // u2's game loses its types (user deleted them) -> only that game is refilled on retry
    await q('DELETE FROM map_categories WHERE user_id=$1', [ids.u2]);
    await q('DELETE FROM app_migrations');
    const r2 = await tx((c) => backfillMapCategories(c));
    assert.equal(r2.categories, 1);
    assert.equal(r2.pinsLinked, 1);
    assert.equal(await count('map_categories WHERE user_id=' + ids.u1), 4);
  });

  test('STYLE_SQL equals styleString for each case', async () => {
    const table = [['blue', 'location'], ['red', 'treasure'], ['green', 'att:12'], ['orange', 'att:123456789'], ['purple', 'battle']];
    for (const [color, icon] of table) {
      const { rows } = await q(
        `INSERT INTO map_categories(user_id,game_id,label,color,icon) VALUES ($1,$2,'sql-parity',$3,$4)
         RETURNING (${STYLE_SQL('map_categories')}) AS s`, [ids.u1, ids.g2, color, icon]);
      assert.equal(rows[0].s, styleString({ color, icon }));
    }
    await q(`DELETE FROM map_categories WHERE label='sql-parity'`);
  });

  test('reconcile un-links a recoloured pin and keeps its colour; second run finds nothing', async () => {
    await q(`UPDATE map_pins SET color='green:treasure' WHERE label='p-red-c'`);
    assert.equal(await reconcileCategoryStyles({ query: q }), 1);
    const p = await pinCat('p-red-c');
    assert.equal(p.category_id, null);
    assert.equal(p.color, 'green:treasure');
    assert.equal(await reconcileCategoryStyles({ query: q }), 0);
    assert.equal((await pinCat('p-red-a')).category_id, await catId('Chest'));
  });

  test('restyle recolours only that type\'s pins', async () => {
    const chest = await catId('Chest');
    const n = await tx((c) => restyleCategoryPins(c, chest, 'purple:treasure'));
    assert.equal(n, 2);   // p-red-a, p-red-b (p-red-c was un-linked)
    assert.equal((await pinCat('p-red-a')).color, 'purple:treasure');
    assert.equal((await pinCat('p-red-b')).color, 'purple:treasure');
    assert.equal((await pinCat('p-green')).color, 'green:quest');
    assert.equal((await pinCat('p-red-c')).color, 'green:treasure');
    await q(`UPDATE map_categories SET color='purple' WHERE id=$1`, [chest]);
    assert.equal(await reconcileCategoryStyles({ query: q }), 0);
  });

  test('selectCategories: counts, order, icon_url and scoping', async () => {
    const list = await selectCategories({ query: q }, { userId: ids.u1, gameId: ids.g1 });
    assert.deepEqual(list.map((c) => c.label), ['Chest', 'Chest B', 'Str', 'Camp']);
    const chest = list[0];
    assert.equal(chest.pin_count, 2);
    assert.equal(chest.found_count, 1);
    assert.equal(chest.icon_url, null);
    assert.equal(list[1].pin_count, 0);
    assert.deepEqual(await selectCategories({ query: q }, { userId: ids.u2, gameId: ids.g1 }), []);
    const one = await selectCategories({ query: q }, { userId: ids.u1, gameId: ids.g1, id: list[2].id });
    assert.equal(one.length, 1);
    assert.equal(one[0].label, 'Str');

    const att = (await q(`INSERT INTO game_attachments(game_id,user_id,set_type,url) VALUES ($1,$2,'icons','/uploads/games/${ids.g1}/icons/a.png') RETURNING id`, [ids.g1, ids.u1])).rows[0].id;
    const other = (await q(`INSERT INTO game_attachments(game_id,user_id,set_type,url) VALUES ($1,$2,'notes','/uploads/x.png') RETURNING id`, [ids.g1, ids.u1])).rows[0].id;
    const withIcon = (await q(`INSERT INTO map_categories(user_id,game_id,label,icon) VALUES ($1,$2,'img','att:${att}') RETURNING id`, [ids.u1, ids.g1])).rows[0].id;
    const wrongSet = (await q(`INSERT INTO map_categories(user_id,game_id,label,icon) VALUES ($1,$2,'img-notes','att:${other}') RETURNING id`, [ids.u1, ids.g1])).rows[0].id;
    const missing = (await q(`INSERT INTO map_categories(user_id,game_id,label,icon) VALUES ($1,$2,'img-gone','att:987654') RETURNING id`, [ids.u1, ids.g1])).rows[0].id;
    const after = await selectCategories({ query: q }, { userId: ids.u1, gameId: ids.g1 });
    const url = (id) => after.find((c) => c.id === id).icon_url;
    assert.equal(url(withIcon), `/uploads/games/${ids.g1}/icons/a.png`);
    assert.equal(url(wrongSet), null);
    assert.equal(url(missing), null);

    // adopt refuses image types
    assert.deepEqual(await adoptUncategorisedPins({ query: q }, { userId: ids.u1, categoryId: withIcon }), { imageIcon: true });
    await q('DELETE FROM map_categories WHERE id = ANY($1::int[])', [[withIcon, wrongSet, missing]]);
  });

  test('adopt links only uncategorised pins of the right style, user and game', async () => {
    // p-blue-loc is linked to Camp; unlink it and add a second uncategorised pin on another playthrough map
    await q(`UPDATE map_pins SET category_id=NULL WHERE label='p-blue-loc'`);
    await q(`INSERT INTO map_pins(map_id,label,color) VALUES ($1,'p-blue-loc2','blue:location')`, [ids.m2]);
    const camp = await catId('Camp');
    // another game of the same user with an identical style must not be touched
    const mOther = (await q('INSERT INTO game_maps(game_id,user_id) VALUES ($1,$2) RETURNING id', [ids.g2, ids.u1])).rows[0].id;
    await q(`INSERT INTO map_pins(map_id,label,color) VALUES ($1,'p-other-game','blue:location')`, [mOther]);

    // another user cannot adopt for this category
    assert.deepEqual(await adoptUncategorisedPins({ query: q }, { userId: ids.u2, categoryId: camp }), { notFound: true });
    assert.deepEqual(await adoptUncategorisedPins({ query: q }, { userId: ids.u1, categoryId: 2147483000 }), { notFound: true });

    assert.deepEqual(await adoptUncategorisedPins({ query: q }, { userId: ids.u1, categoryId: camp }), { adopted: 2 });
    assert.equal((await pinCat('p-blue-loc')).category_id, camp);
    assert.equal((await pinCat('p-blue-loc2')).category_id, camp);
    assert.equal((await pinCat('p-other-game')).category_id, null);
    assert.equal((await pinCat('p-u2-blue-loc')).category_id, await catId('Town'));
    assert.deepEqual(await adoptUncategorisedPins({ query: q }, { userId: ids.u1, categoryId: camp }), { adopted: 0 });
  });

  test('deleting a category un-links pins and keeps their colour', async () => {
    const camp = await catId('Camp');
    await q('DELETE FROM map_categories WHERE id=$1', [camp]);
    const p = await pinCat('p-blue-loc');
    assert.equal(p.category_id, null);
    assert.equal(p.color, 'blue:location');
  });

  test('an old-build pin insert (no category_id) works', async () => {
    await q(`INSERT INTO map_pins(map_id,label,color) VALUES ($1,'old-build','red:battle')`, [ids.m1]);
    assert.equal((await pinCat('old-build')).category_id, null);
  });

  test('deleting a game cascades its types; pins are deleted with the maps', async () => {
    assert.ok(await count('map_categories WHERE user_id=' + ids.u2) > 0);
    await q('DELETE FROM games WHERE id=$1', [ids.g3]);
    assert.equal(await count('map_categories WHERE user_id=' + ids.u2), 0);
  });

  test('settings are still untouched at the end', async () => {
    const rows = await settingsSnapshot();
    assert.equal(rows.length, 6);
    const g1 = rows.find((r) => r.key === `map_defaults_${ids.g1}`);
    assert.equal(JSON.parse(g1.v).length, 6);
  });
});
