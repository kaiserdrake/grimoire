// A notes/maps image of this game is unused when no map uses it as its image and
// its URL appears nowhere a page could still show it: any of the user's notes,
// map pins, games, bulletin posts or settings. Rows are matched as whole-row text
// so a column added later is covered too. Preset icons ('icons') are left alone.
// NOTE: if 'icons' is ever included here, map_categories.icon = 'att:' || a.id must become a
// NOT EXISTS: that reference holds an id, not a URL, so the strpos(... a.url) checks can't see it.
const UNUSED_BY_USER = `
  a.user_id = $2 AND a.set_type IN ('notes', 'maps')
  AND NOT EXISTS (SELECT 1 FROM game_maps m WHERE m.attachment_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM note_files n WHERE n.user_id = a.user_id AND strpos(n.content, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM map_pins p JOIN game_maps m ON m.id = p.map_id
                  WHERE m.user_id = a.user_id AND strpos(p::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM games g WHERE strpos(g::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM bulletin_posts b WHERE strpos(b::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM user_settings us WHERE us.user_id = a.user_id AND strpos(us.value::text, a.url) > 0)
`;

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
