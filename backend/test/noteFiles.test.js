import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateNoteFile } from '../src/noteFiles.js';

// One note, behaving as the two statements do.
function table(content) {
  const row = { id: 1, user_id: 2, title: 'T', content };
  const query = async (sql, params) => {
    if (sql.startsWith('SELECT')) return { rows: params[0] === row.id && params[1] === row.user_id ? [{ ...row }] : [] };
    assert.match(sql, /\$5::text IS NULL OR content = \$5::text/);
    const [title, next, id, userId, guard] = params;
    if (id !== row.id || userId !== row.user_id || (guard !== null && guard !== row.content)) return { rows: [] };
    assert.match(sql, /title=COALESCE\(\$1, title\), content=COALESCE\(\$2, content\)/);
    Object.assign(row, { title: title ?? row.title, content: next ?? row.content });
    return { rows: [{ ...row }] };
  };
  return { row, query };
}
const update = (t, body) => updateNoteFile(t.query, { fileId: 1, userId: 2, ...body });

test('without `expected` the note is written as before', async () => {
  const t = table('a');
  assert.equal((await update(t, { content: 'b' })).status, 200);
  assert.equal((await update(t, { title: 'New' })).note.content, 'b');
  assert.equal(t.row.title, 'New');
});

test('a write expecting older text is refused', async () => {
  const t = table('newer');
  assert.equal((await update(t, { content: 'mine', expected: 'older' })).status, 409);
  assert.equal(t.row.content, 'newer');
  assert.equal((await update(t, { content: 'mine', expected: 'newer' })).status, 200);
  assert.equal(t.row.content, 'mine');
  assert.equal((await update(t, { content: '', expected: '' })).status, 409);
});

test('a rename writes no text, whatever was saved meanwhile', async () => {
  const t = table('old');
  const { query } = t;
  // Text saved between the existence check and the write.
  t.query = async (sql, params) => {
    const out = await query(sql, params);
    if (sql.startsWith('SELECT')) t.row.content = 'newer';
    return out;
  };
  assert.equal((await update(t, { title: 'Renamed' })).status, 200);
  assert.deepEqual([t.row.title, t.row.content], ['Renamed', 'newer']);
});

test('another user’s note is not found', async () => {
  const t = table('a');
  assert.equal((await updateNoteFile(t.query, { fileId: 1, userId: 3, content: 'x' })).status, 404);
  assert.equal(t.row.content, 'a');
});
