// Shared by startup migrations and fresh installs.
export const FOREIGN_KEY_INDEX_DDL = [
  `CREATE INDEX IF NOT EXISTS games_user_id_idx ON games(user_id)`,
  `CREATE INDEX IF NOT EXISTS playthroughs_game_id_idx ON playthroughs(game_id)`,
  `CREATE INDEX IF NOT EXISTS playthroughs_user_id_idx ON playthroughs(user_id)`,
  `CREATE INDEX IF NOT EXISTS playthrough_sessions_playthrough_id_idx ON playthrough_sessions(playthrough_id)`,
  `CREATE INDEX IF NOT EXISTS playthrough_sessions_user_id_idx ON playthrough_sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS note_files_playthrough_id_idx ON note_files(playthrough_id)`,
  `CREATE INDEX IF NOT EXISTS game_attachments_user_id_idx ON game_attachments(user_id)`,
  `CREATE INDEX IF NOT EXISTS game_attachments_game_user_idx ON game_attachments(game_id, user_id)`,
  `CREATE INDEX IF NOT EXISTS game_maps_playthrough_id_idx ON game_maps(playthrough_id)`,
  `CREATE INDEX IF NOT EXISTS game_maps_attachment_id_idx ON game_maps(attachment_id)`,
  `CREATE INDEX IF NOT EXISTS bulletin_posts_note_file_id_idx ON bulletin_posts(note_file_id)`,
];
