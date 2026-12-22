import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteWithAttachments } from '../src/attachmentCleanup.js';
import { attachmentPath } from '../src/uploadPolicy.js';

const root = '/data/uploads';
const image = {
  id: 5, game_id: 2, set_type: 'notes', filename: 'image.png',
  url: '/uploads/games/2/notes/image.png', file_path: '/data/uploads/games/2/notes/image.png',
};

test('uncertain paths and mismatched records are retained', () => {
  assert.equal(attachmentPath(root, image), image.file_path);
  for (const change of [
    { game_id: null }, { game_id: 3 }, { set_type: '..' }, { filename: '../image.png' },
    { file_path: '/tmp/image.png' }, { url: '/uploads/games/3/notes/image.png' },
  ]) assert.equal(attachmentPath(root, { ...image, ...change }), null);
});

for (const userId of [null, 12]) {
  test(`${userId ? 'user' : 'game'} delete detaches first and only returns confirmed unused files`, async () => {
    const calls = [];
    const client = {
      async query(sql, params) {
        calls.push(sql.split(' ')[0]);
        if (sql.startsWith('SELECT')) {
          assert.deepEqual(params, [[2], userId]);
          return { rows: [image, { ...image, id: 6 }, { ...image, id: 7, url: '' }] };
        }
        if (sql.startsWith('UPDATE')) {
          assert.deepEqual(params, [[2], userId, [5, 6, 7]]);
          return;
        }
        assert.deepEqual(params, [[5, 6]]);
        for (const table of ['note_files', 'map_pins', 'game_maps', 'games', 'playthroughs', 'user_settings', 'bulletin_posts', 'map_categories']) {
          assert.ok(sql.includes('FROM ' + table));
        }
        assert.ok(sql.includes("c.icon = 'att:'"));
        assert.doesNotMatch(sql, /user_id\s*=/);
        // The database retained the referenced row and returned only the unused one.
        return { rows: [{ file_path: 'unused' }] };
      },
    };
    const result = await deleteWithAttachments(client, [2], userId, async () => {
      calls.push('parent');
      return { rowCount: 1 };
    }, row => attachmentPath(root, row));
    assert.deepEqual(calls, ['SELECT', 'UPDATE', 'parent', 'DELETE']);
    assert.deepEqual(result, [{ file_path: 'unused' }]);
  });
}

test('failed parent deletion aborts before any file can be selected for unlink', async () => {
  const client = { query: async () => ({ rows: [image] }) };
  await assert.rejects(deleteWithAttachments(client, [2], null, async () => ({ rowCount: 0 }), assert.fail),
    /Parent deletion failed/);
});
