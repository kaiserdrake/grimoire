import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { deleteUnusedImages, noteImageUrls } from '../src/attachmentCleanup.js';
import { openTestPool, skipReason } from './helpers/testDb.js';

describe('attachment cleanup (database)', { skip: skipReason() }, () => {
  let pool;
  const q = (text, params) => pool.query(text, params);

  before(async () => {
    pool = await openTestPool({ schema: 'attachment_cleanup_test' });
    await q(`
      CREATE TABLE game_attachments (id INT PRIMARY KEY, game_id INT, user_id INT, set_type TEXT, url TEXT, file_path TEXT);
      CREATE TABLE note_files (id INT, user_id INT, content TEXT, playthrough_id INT);
      CREATE TABLE playthroughs (id INT, game_id INT);
      CREATE TABLE game_maps (id INT, user_id INT, attachment_id INT REFERENCES game_attachments ON DELETE SET NULL);
      CREATE TABLE map_pins (map_id INT, label TEXT);
      CREATE TABLE games (description TEXT);
      CREATE TABLE bulletin_posts (body TEXT);
      CREATE TABLE user_settings (user_id INT, value TEXT);
    `);
  });
  after(async () => { if (pool) { await q('DROP SCHEMA IF EXISTS attachment_cleanup_test CASCADE'); await pool.end(); } });

  test('deleting a note removes only its unshared image', async () => {
    const shared = '/uploads/games/1/notes/shared.png';
    const single = '/uploads/games/1/notes/single.png';
    await q(`INSERT INTO game_attachments VALUES
      (1,1,1,'notes',$1,'shared'), (2,1,1,'notes',$2,'single')`, [shared, single]);
    await q('INSERT INTO note_files VALUES (1,1,$1), (2,1,$2)', [`${shared} ${single}`, `![](${shared})`]);
    const remove = async (id) => {
      const { rows } = await q('DELETE FROM note_files WHERE id=$1 RETURNING content', [id]);
      return deleteUnusedImages(q, 1, { urls: noteImageUrls(rows[0].content) });
    };
    assert.deepEqual(await remove(1), [{ file_path: 'single' }]);
    assert.deepEqual(await remove(2), [{ file_path: 'shared' }]);
  });

  test('map image survives another map, a note and a settings reference', async () => {
    const url = '/uploads/games/1/maps/map.png';
    await q("INSERT INTO game_attachments VALUES (3,1,1,'maps',$1,'map')", [url]);
    await q('INSERT INTO game_maps VALUES (1,1,3), (2,1,3)');
    const cleanup = () => deleteUnusedImages(q, 1, { attachmentId: 3 });
    await q('DELETE FROM game_maps WHERE id=1');
    assert.deepEqual(await cleanup(), []);
    await q('INSERT INTO note_files VALUES (3,1,$1)', [url]);
    await q('DELETE FROM game_maps WHERE id=2');
    assert.deepEqual(await cleanup(), []);
    await q('INSERT INTO user_settings VALUES (1,$1)', [url]);
    await q('DELETE FROM note_files WHERE id=3');
    assert.deepEqual(await cleanup(), []);
    await q('DELETE FROM user_settings');
    assert.deepEqual(await deleteUnusedImages(q, 2, { attachmentId: 3 }), []);
    assert.deepEqual(await cleanup(), [{ file_path: 'map' }]);
  });

  test('replacing a map image preserves the old image referenced by a pin', async () => {
    const url = '/uploads/games/1/maps/old.png';
    await q(`INSERT INTO game_attachments VALUES
      (4,1,1,'maps',$1,'old'), (5,1,1,'maps','/uploads/games/1/maps/new.png','new')`, [url]);
    await q('INSERT INTO game_maps VALUES (4,1,4)');
    await q('INSERT INTO map_pins VALUES (4,$1)', [`![](${url})`]);
    await q('UPDATE game_maps SET attachment_id=5 WHERE id=4');
    assert.deepEqual(await deleteUnusedImages(q, 1, { attachmentId: 4 }), []);
    await q('DELETE FROM map_pins WHERE map_id=4');
    assert.deepEqual(await deleteUnusedImages(q, 1, { attachmentId: 4 }), [{ file_path: 'old' }]);
  });

  test('direct deletion by id respects note references across games', async () => {
    const url = '/uploads/games/2/notes/table.png';
    await q("INSERT INTO game_attachments VALUES (6,2,1,'notes',$1,'table')", [url]);
    await q('INSERT INTO playthroughs VALUES (6,3)');
    await q('INSERT INTO note_files VALUES (6,1,$1,6)', [url]);
    assert.deepEqual(await deleteUnusedImages(q, 1, { attachmentId: 6 }), []);
    await q('DELETE FROM note_files WHERE id=6');
    assert.deepEqual(await deleteUnusedImages(q, 1, { attachmentId: 6 }), [{ file_path: 'table' }]);
  });
});
