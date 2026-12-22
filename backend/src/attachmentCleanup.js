// Search surviving content across all owners. URLs can be pasted into another
// user's notes or settings, and map images can also be referenced by id.
const UNREFERENCED = `
  NOT EXISTS (SELECT 1 FROM game_maps m WHERE m.attachment_id = a.id OR strpos(m::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM note_files n WHERE strpos(n::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM map_pins p WHERE strpos(p::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM games g WHERE strpos(g::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM playthroughs t WHERE strpos(t::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM bulletin_posts b WHERE strpos(b::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM user_settings us WHERE strpos(us::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM game_attachments other WHERE other.id <> a.id
                  AND (other.url = a.url OR other.file_path = a.file_path))
`;

const UNUSED_BY_USER = `
  a.user_id = $2 AND a.game_id IS NOT NULL AND a.set_type IN ('notes', 'maps')
  AND ${UNREFERENCED}
`;

// Run under the parent row locks, inside the delete transaction. Keep the
// original attachment id and URL through the cascade, including for icons.
export async function deleteWithAttachments(client, gameIds, deletedUserId, deleteParent, safeFile) {
  const { rows } = await client.query(
    `SELECT id, game_id, filename, set_type, file_path, url FROM game_attachments
     WHERE game_id = ANY($1::int[]) OR user_id = $2 FOR UPDATE`,
    [gameIds, deletedUserId]
  );
  if (rows.length) {
    await client.query(
      `UPDATE game_attachments
       SET game_id = CASE WHEN game_id = ANY($1::int[]) THEN NULL ELSE game_id END,
           user_id = CASE WHEN user_id = $2 THEN NULL ELSE user_id END
       WHERE id = ANY($3::int[])`,
      [gameIds, deletedUserId, rows.map(row => row.id)]
    );
  }
  const deleted = await deleteParent();
  if (!deleted.rowCount) throw new Error('Parent deletion failed');

  const candidates = [];
  const games = new Set(gameIds);
  for (const row of rows) {
    if (games.has(row.game_id) && await safeFile(row)) candidates.push(row.id);
  }
  if (!candidates.length) return [];
  const result = await client.query(
    `DELETE FROM game_attachments a
     WHERE a.id = ANY($1::int[]) AND a.game_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM map_categories c
                       WHERE c.icon = 'att:' || a.id::text OR strpos(c::text, a.url) > 0)
       AND ${UNREFERENCED}
     RETURNING a.file_path`,
    [candidates]
  );
  return result.rows;
}

export const UNUSED_ATTACHMENT_WHERE = `a.game_id = $1 AND ${UNUSED_BY_USER}`;

export function noteImageUrls(content) {
  return (content || '').match(/\/uploads\/games\/\d+\/notes\/[^\s)"']+/g) || [];
}

// For automatic cleanup, remove the old reference before checking for remaining uses.
export async function deleteUnusedImages(query, userId, { urls = [], attachmentId = null }) {
  if (!urls.length && !attachmentId) return [];
  const result = await query(
    `DELETE FROM game_attachments a
     WHERE (a.url = ANY($1::text[]) OR a.id = $3) AND ${UNUSED_BY_USER}
     RETURNING a.file_path`,
    [urls, userId, attachmentId]
  );
  return result.rows;
}
