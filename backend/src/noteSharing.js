import { timingSafeEqual } from 'node:crypto';

// PostgreSQL returns gen_random_uuid() in canonical 36-byte form.
export function matchesShareKey(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string' ||
      expected.length !== 36 || supplied.length !== 36) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function canReadNote(note, userId, token) {
  return !!note && ((userId != null && note.user_id === userId) ||
    matchesShareKey(note.share_token, token));
}
