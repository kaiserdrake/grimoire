// Role changes may happen outside the app. Rotate even if a later edit restores the old value.
export const SESSION_DDL = `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
  CREATE OR REPLACE FUNCTION revoke_user_sessions() RETURNS trigger AS $$
  BEGIN
    NEW.session_version := OLD.session_version + 1;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;
  CREATE OR REPLACE TRIGGER revoke_sessions BEFORE UPDATE OF password_hash, role ON users
    FOR EACH ROW WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash OR OLD.role IS DISTINCT FROM NEW.role)
    EXECUTE FUNCTION revoke_user_sessions();
`;

export function currentSession(claims, user) {
  return !!user && Number.isInteger(claims.version) && claims.id === user.id && claims.version === user.session_version;
}

// Only the immediate peer may supply a client address. Express walks XFF right to left.
export function trustProxy(peer, hop, proxy) {
  return hop === 0 && !!proxy && peer.replace(/^::ffff:/i, '') === proxy;
}

export function accountIpKey(userId, ipKey) {
  return `${userId}:${ipKey}`;
}

// A distributed attack can add latency, never disable password verification.
export function loginDelay(attempts) {
  return Math.min(3000, Math.max(0, attempts - 10) * 250);
}
