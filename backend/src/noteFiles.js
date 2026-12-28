// Updating a note file. `expected` makes the write conditional: it is refused
// when the note's text is no longer that, so an editor working from an older copy
// (the build's skill editor) can't overwrite a newer one.

export async function updateNoteFile(query, { fileId, userId, title, content, expected }) {
  const existing = await query(
    'SELECT id, title, content FROM note_files WHERE id=$1 AND user_id=$2',
    [fileId, userId]
  );
  if (existing.rows.length === 0) return { status: 404, message: 'Note file not found.' };
  const cur = existing.rows[0];
  const guard = typeof expected === 'string' ? expected : null;

  const result = await query(
    `UPDATE note_files SET title=$1, content=$2, updated_at=NOW()
     WHERE id=$3 AND user_id=$4 AND ($5::text IS NULL OR content = $5::text)
     RETURNING id, title, content, updated_at`,
    [
      title !== undefined ? title : cur.title,
      content !== undefined ? content : cur.content,
      fileId,
      userId,
      guard,
    ]
  );
  if (!result.rows.length) return { status: 409, message: 'The note changed since it was read.' };
  return { status: 200, note: result.rows[0] };
}
