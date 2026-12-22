import crypto from 'crypto';
import { currentSession } from './sessionPolicy.js';
import jwt from 'jsonwebtoken';
import { query } from './db.js';

export const TOKEN_PREFIX = 'grim_';
const TOKEN_SHAPE = /^grim_[A-Za-z0-9_-]{43}$/;

export const hashApiToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');

export const generateApiToken = () => {
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
  return { token, hash: hashApiToken(token), prefix: token.slice(0, 12) };
};

// Returns null when no Authorization header is present, otherwise
// { ok:false, status, message, reason } or { ok:true, user, auth }.
export const resolveBearer = async (req) => {
  const header = req.headers?.authorization;
  if (header === undefined) return null;

  const fail = (status, reason, message = 'Invalid or expired token.') => {
    console.warn(`api token auth failed: ${reason} ip=${req.ip} path=${req.path}`);
    return { ok: false, status, message, reason };
  };

  const m = /^Bearer (\S+)$/.exec(String(header));
  if (!m || !TOKEN_SHAPE.test(m[1])) return fail(401, 'malformed');

  const { rows } = await query(
    `SELECT t.id AS token_id, t.scope, u.id, u.email, u.role, u.name
       FROM api_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND (t.expires_at IS NULL OR t.expires_at > NOW())`,
    [hashApiToken(m[1])]
  );
  if (!rows.length) return fail(401, 'unknown-or-expired');
  const row = rows[0];

  if (row.scope === 'read' && req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(403, 'read-only', 'This token is read-only.');
  }

  query(
    `UPDATE api_tokens SET last_used_at = NOW()
      WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '1 minute')`,
    [row.token_id]
  ).catch(() => {});

  return {
    ok: true,
    user: { id: row.id, email: row.email, role: row.role, name: row.name },
    auth: { type: 'token', tokenId: row.token_id, scope: row.scope },
  };
};

export function issueSession(res, user) {
  const token = jwt.sign({ id: user.id, version: user.session_version }, process.env.JWT_SECRET, { expiresIn: '84h' });
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 84 * 60 * 60 * 1000,
  });
}

export async function sessionUser(req) {
  if (!req.cookies?.token) return null;
  let claims;
  try {
    claims = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
  const { rows } = await query('SELECT id, name, email, role, session_version FROM users WHERE id=$1', [claims.id]);
  if (!currentSession(claims, rows[0])) return null;
  const { id, name, email, role } = rows[0];
  return { id, name, email, role };
}

export const isAuthenticated = async (req, res, next) => {
  try {
    const result = await resolveBearer(req);
    if (result) {
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      req.user = result.user;
      req.auth = result.auth;
      return next();
    }
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({ message: 'Authentication required.' });
    }
    req.user = await sessionUser(req);
    if (!req.user) return res.status(401).json({ message: 'Invalid or expired token.' });
    req.auth = { type: 'session' };
    next();
  } catch (err) {
    console.error('auth error:', err.message);
    return res.status(500).json({ message: 'Authentication error.' });
  }
};

export const optionalBearer = async (req, res, next) => {
  try {
    const result = await resolveBearer(req);
    if (!result) return next();
    if (!result.ok) return res.status(result.status).type('text/plain').send(result.message);
    req.user = result.user;
    req.auth = result.auth;
    next();
  } catch (err) {
    console.error('auth error:', err.message);
    return res.status(500).type('text/plain').send('Authentication error.');
  }
};

export const requireSession = (req, res, next) => {
  if (req.auth?.type !== 'session') {
    return res.status(403).json({ message: 'This endpoint requires a signed-in session.' });
  }
  next();
};

export const isAdmin = (req, res, next) => {
  if (req.auth?.type === 'token' || req.user?.role !== 'Admin') {
    return res.status(403).json({ message: 'Admin access required.' });
  }
  next();
};
