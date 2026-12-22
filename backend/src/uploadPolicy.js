import path from 'node:path';

export function gameDirectory(root, gameId) {
  if (!Number.isSafeInteger(gameId) || gameId <= 0) return null;
  return path.resolve(root, 'games', String(gameId));
}

export function quotaRemaining(user, usage, size) {
  if (user.role === 'Admin') return null;
  const remaining = Number(user.storage_quota) - Number(usage);
  return size > remaining ? Math.max(0, remaining) : null;
}

// Only canonical records for this game are eligible. Unknown layouts stay intact.
export function attachmentPath(root, row) {
  const dir = gameDirectory(root, row.game_id);
  if (!dir || !['notes', 'maps', 'icons'].includes(row.set_type)) return null;
  if (!/^[a-zA-Z0-9_-]+\.(png|jpe?g|gif|webp)$/.test(row.filename)) return null;
  const file = path.join(dir, row.set_type, row.filename);
  const url = `/uploads/games/${row.game_id}/${row.set_type}/${row.filename}`;
  return row.file_path === file && row.url === url ? file : null;
}
