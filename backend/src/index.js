import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import crypto from 'crypto';
import fetch from 'node-fetch';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { query, withTransaction } from './db.js';
import { safeFetch, SafeFetchError } from './safeFetch.js';
import { finalizeUploadedFile } from './uploadSniff.js';
import { checkIconImage, ICON_MAX_BYTES } from './uploadCheck.js';
import {
  parseId, validateCategoryInput, styleString, iconAttachmentId, resolvePinCategoryUpdate,
  MAP_CATEGORY_DDL, backfillMapCategories, reconcileCategoryStyles, restyleCategoryPins,
  adoptUncategorisedPins, selectCategories, isValidPinStyle,
} from './mapCategories.js';
import { MAP_FLOOR_DDL, validateLayerInput, moveMapLayer } from './mapFloors.js';
import { isAuthenticated, isAdmin, requireSession, optionalBearer, generateApiToken } from './auth.js';

dotenv.config();

// Personal satisfaction rating: continuous float clamped to [1, 5].
// Returns the clamped number, or null if the input is not a finite number.
const clampRating = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(5, Math.max(1, n));
};

const formatBytes = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const app = express();
const PORT = 3001;

// ── UPLOAD DIR SETUP ──────────────────────────────────────────────────────────
const DATA_PATH = '/data';
const UPLOADS_ROOT = path.join(DATA_PATH, 'uploads');
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const UPLOAD_MAX_BYTES = 50 * 1024 * 1024; // 50 MB, shared by multer and URL fetch

// multer instance — destination resolved per-request in the route handlers
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const { gameId, set } = req.params;
      const dir = path.join(UPLOADS_ROOT, 'games', String(gameId), set);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    // Temporary name: the route sniffs the content and renames the file to the
    // real image extension (finalizeUploadedFile). Client names are never used.
    filename: (_req, _file, cb) => {
      cb(null, `${crypto.randomUUID()}.upload`);
    },
  }),
  limits: { fileSize: UPLOAD_MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed.'));
    }
    cb(null, true);
  },
});

// ── CORS ──────────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const allowedOrigins = [
    'http://localhost:8087',
    'http://localhost:8087',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://grimoire-frontend:3000',
    'http://grimoire.laeradsphere.com',
    // Extra origins per environment, e.g. the dev frontend over Tailscale.
    ...(process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
  ];
  const origin = req.headers.origin;
  if (allowedOrigins.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
  }
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: '20mb' }));
app.use(cookieParser());

// ── STATIC FILE SERVING ───────────────────────────────────────────────────────
// Serves uploaded files at /uploads/games/{gameId}/{set}/{filename}
// nosniff + CSP sandbox: a file opened as a document (e.g. an .html/.svg stored by an older upload)
// can't run scripts. Neither header affects <img> loads, so images still render cross-origin.
app.use('/uploads', optionalBearer, express.static(UPLOADS_ROOT, {
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  },
}));

// ── HEALTH ────────────────────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'healthy', database: 'connected', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'unhealthy', database: 'disconnected' });
  }
});

// ── CONFIG ────────────────────────────────────────────────────────────────────
app.get('/api/config', (req, res) => {
  const apiUrl = process.env.API_PUBLIC_URL
    || `${req.protocol}://${req.headers.host}`;
  res.json({ apiUrl });
});

// ── IGDB TOKEN CACHE (per user) ───────────────────────────────────────────────
const igdbTokenCache = new Map(); // userId -> { token, expiry }

const getIgdbToken = async (clientId, clientSecret, userId) => {
  const cached = igdbTokenCache.get(userId);
  if (cached && Date.now() < cached.expiry) return cached.token;
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${clientId}&client_secret=${clientSecret}&grant_type=client_credentials`,
    { method: 'POST' }
  );
  if (!res.ok) throw new Error('Failed to obtain IGDB token');
  const data = await res.json();
  igdbTokenCache.set(userId, {
    token: data.access_token,
    expiry: Date.now() + (data.expires_in - 60) * 1000,
  });
  return data.access_token;
};

// ── IGDB CREDENTIALS ──────────────────────────────────────────────────────────
app.get('/api/igdb/credentials', isAuthenticated, requireSession, async (req, res) => {
  try {
    const result = await query(
      'SELECT igdb_client_id, igdb_client_secret FROM users WHERE id=$1',
      [req.user.id]
    );
    const row = result.rows[0];
    res.json({
      igdb_client_id:     row.igdb_client_id     || null,
      // Never send the secret back in full — just signal whether it's set
      igdb_client_secret: row.igdb_client_secret ? '••••••••' : null,
    });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.put('/api/igdb/credentials', isAuthenticated, requireSession, async (req, res) => {
  const { igdb_client_id, igdb_client_secret } = req.body;
  try {
    await query(
      'UPDATE users SET igdb_client_id=$1, igdb_client_secret=$2 WHERE id=$3',
      [igdb_client_id || null, igdb_client_secret || null, req.user.id]
    );
    // Invalidate cached token for this user since credentials changed
    igdbTokenCache.delete(req.user.id);
    res.json({ message: 'IGDB credentials updated.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── IGDB SEARCH PROXY ─────────────────────────────────────────────────────────
app.get('/api/igdb/search', isAuthenticated, async (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 2) {
    return res.status(400).json({ message: 'Query must be at least 2 characters.' });
  }

  // ── Resolve user's IGDB credentials ──────────────────────────────────────
  const credResult = await query(
    'SELECT igdb_client_id, igdb_client_secret FROM users WHERE id=$1',
    [req.user.id]
  ).catch(() => null);
  const clientId     = credResult?.rows[0]?.igdb_client_id     || null;
  const clientSecret = credResult?.rows[0]?.igdb_client_secret || null;
  if (!clientId || !clientSecret) {
    return res.status(400).json({ message: 'IGDB credentials not configured. Please set them in Settings.' });
  }

  // ── ID lookup: "id:XXXXX" ─────────────────────────────────────────────────
  const idMatch = q.trim().match(/^id:(\d+)$/i);

  if (idMatch) {
    const igdbId = parseInt(idMatch[1], 10);
    try {
      const token = await getIgdbToken(clientId, clientSecret, req.user.id);
      const igdbRes = await fetch('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: {
          'Client-ID': clientId,
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'text/plain',
        },
        body: `
          fields id, name, summary, cover.url,
                 genres.name, franchises.name,
                 involved_companies.company.name, involved_companies.developer, involved_companies.publisher,
                 release_dates.platform.name, release_dates.date, release_dates.human,
                 game_modes.name,
                 hypes, rating, aggregated_rating;
          where id = ${igdbId};
          limit 1;
        `,
      });
      if (!igdbRes.ok) throw new Error('IGDB API error');
      const games = await igdbRes.json();

      let ttbMap = {};
      if (games.length > 0) {
        try {
          const ttbRes = await fetch('https://api.igdb.com/v4/game_time_to_beats', {
            method: 'POST',
            headers: {
              'Client-ID': process.env.IGDB_CLIENT_ID,
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'text/plain',
            },
            body: `fields game_id, normally; where game_id = (${igdbId}); limit 1;`,
          });
          if (ttbRes.ok) {
            const ttbData = await ttbRes.json();
            ttbData.forEach((t) => { ttbMap[t.game_id] = t.normally ? Math.round(t.normally / 3600) : null; });
          }
        } catch { /* ttb is optional */ }
      }

      const formatted = games.map((g) => {
        const developers = g.involved_companies?.filter((c) => c.developer).map((c) => c.company.name) || [];
        const publishers = g.involved_companies?.filter((c) => c.publisher).map((c) => c.company.name) || [];
        const releases = g.release_dates?.map((rd) => ({
          platform: rd.platform?.name || null,
          date: rd.date ? new Date(rd.date * 1000).toISOString().split('T')[0] : null,
          human: rd.human || null,
        })) || [];
        return {
          igdb_id: g.id,
          title: g.name,
          summary: g.summary || null,
          cover_url: g.cover?.url ? `https:${g.cover.url.replace('t_thumb', 't_cover_big')}` : null,
          genres: g.genres?.map((x) => x.name) || [],
          series: g.franchises?.[0]?.name || null,
          developer: developers[0] || null,
          publisher: publishers[0] || null,
          time_to_beat: ttbMap[g.id] || null,
          releases,
          rating: g.rating != null ? Math.round(g.rating) : null,
          aggregated_rating: g.aggregated_rating != null ? Math.round(g.aggregated_rating) : null,
        };
      });
      return res.json(formatted);
    } catch (err) {
      console.error('IGDB ID lookup error:', err);
      return res.status(500).json({ message: 'Failed to fetch game by IGDB ID.' });
    }
  }
  try {
    const token = await getIgdbToken(clientId, clientSecret, req.user.id);
    const igdbRes = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'text/plain',
      },
      body: `
        search "${q.trim().replace(/"/g, '')}";
        fields id, name, summary, cover.url,
               genres.name, franchises.name,
               involved_companies.company.name, involved_companies.developer, involved_companies.publisher,
               release_dates.platform.name, release_dates.date, release_dates.human,
               game_modes.name,
               hypes, rating, aggregated_rating;
        limit 10;
        where version_parent = null;
      `,
    });
    if (!igdbRes.ok) throw new Error('IGDB API error');
    const games = await igdbRes.json();

    // Fetch time_to_beat separately (different endpoint)
    const igdbIds = games.map((g) => g.id).filter(Boolean);
    let ttbMap = {};
    if (igdbIds.length > 0) {
      try {
        const ttbRes = await fetch('https://api.igdb.com/v4/game_time_to_beats', {
          method: 'POST',
          headers: {
            'Client-ID': process.env.IGDB_CLIENT_ID,
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'text/plain',
          },
          body: `fields game_id, normally; where game_id = (${igdbIds.join(',')}); limit 10;`,
        });
        if (ttbRes.ok) {
          const ttbData = await ttbRes.json();
          ttbData.forEach((t) => { ttbMap[t.game_id] = t.normally ? Math.round(t.normally / 3600) : null; });
        }
      } catch { /* ttb is optional */ }
    }

    const formatted = games.map((g) => {
      const developers = g.involved_companies?.filter((c) => c.developer).map((c) => c.company.name) || [];
      const publishers = g.involved_companies?.filter((c) => c.publisher).map((c) => c.company.name) || [];
      const releases = g.release_dates?.map((rd) => ({
        platform: rd.platform?.name || null,
        date: rd.date ? new Date(rd.date * 1000).toISOString().split('T')[0] : null,
        human: rd.human || null,
      })) || [];

      return {
        igdb_id: g.id,
        title: g.name,
        summary: g.summary || null,
        cover_url: g.cover?.url ? `https:${g.cover.url.replace('t_thumb', 't_cover_big')}` : null,
        genres: g.genres?.map((x) => x.name) || [],
        series: g.franchises?.[0]?.name || null,
        developer: developers[0] || null,
        publisher: publishers[0] || null,
        time_to_beat: ttbMap[g.id] || null,
        releases,
        rating: g.rating != null ? Math.round(g.rating) : null,
        aggregated_rating: g.aggregated_rating != null ? Math.round(g.aggregated_rating) : null,
      };
    });
    res.json(formatted);
  } catch (err) {
    console.error('IGDB search error:', err);
    res.status(500).json({ message: 'Failed to search IGDB. Check API credentials.' });
  }
});

// ── AUTH ──────────────────────────────────────────────────────────────────────
app.post('/api/login', async (req, res) => {
  const { usernameOrEmail, password } = req.body;
  if (!usernameOrEmail || !password) {
    return res.status(400).json({ message: 'Username/email and password are required.' });
  }
  try {
    const field = usernameOrEmail.includes('@') ? 'email' : 'name';
    const result = await query(`SELECT * FROM users WHERE ${field} = $1`, [usernameOrEmail]);
    if (result.rows.length === 0) return res.status(401).json({ message: 'Invalid credentials.' });

    const user = result.rows[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ message: 'Invalid credentials.' });

    const payload = { id: user.id, email: user.email, role: user.role, name: user.name };
    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '84h' });
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 84 * 60 * 60 * 1000,
    });
    res.json({ message: 'Login successful.', user: { id: user.id, email: user.email, role: user.role, name: user.name } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ message: 'Server error during login.' });
  }
});

app.post('/api/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ message: 'Logout successful.' });
});

app.get('/api/me', isAuthenticated, (req, res) => {
  res.json({
    user: req.user,
    auth: { type: req.auth?.type || 'session', scope: req.auth?.scope || null },
  });
});

// ── API TOKENS (session-only) ─────────────────────────────────────────────────
const MAX_TOKENS_PER_USER = 25;
const ALLOWED_EXPIRY_DAYS = [30, 90, 365];

app.get('/api/tokens', isAuthenticated, requireSession, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, name, token_prefix, scope, created_at, last_used_at, expires_at
         FROM api_tokens WHERE user_id=$1 ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('List tokens error:', err.message);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/tokens', isAuthenticated, requireSession, async (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > 100) {
    return res.status(400).json({ message: 'Name must be 1-100 characters.' });
  }
  const scope = body.scope === undefined ? 'read' : body.scope;
  if (scope !== 'read' && scope !== 'write') {
    return res.status(400).json({ message: "Scope must be 'read' or 'write'." });
  }
  const days = body.expiresInDays === undefined ? 90 : body.expiresInDays;
  if (days !== null && !ALLOWED_EXPIRY_DAYS.includes(days)) {
    return res.status(400).json({ message: 'expiresInDays must be 30, 90, 365 or null.' });
  }
  try {
    const count = await query('SELECT COUNT(*)::int AS n FROM api_tokens WHERE user_id=$1', [req.user.id]);
    if (count.rows[0].n >= MAX_TOKENS_PER_USER) {
      return res.status(409).json({ message: `Token limit reached (${MAX_TOKENS_PER_USER}). Revoke one first.` });
    }
    const { token, hash, prefix } = generateApiToken();
    const result = await query(
      `INSERT INTO api_tokens (user_id, name, token_hash, token_prefix, scope, expires_at)
       VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::int IS NULL THEN NULL ELSE NOW() + ($6::int * INTERVAL '1 day') END)
       RETURNING id, name, token_prefix, scope, created_at, expires_at`,
      [req.user.id, name, hash, prefix, scope, days]
    );
    const row = result.rows[0];
    console.log(`api token created user=${req.user.id} token=${row.id} prefix=${row.token_prefix} scope=${row.scope}`);
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ ...row, token });
  } catch (err) {
    console.error('Create token error:', err.message);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/tokens/:id', isAuthenticated, requireSession, async (req, res) => {
  const tokenId = parseInt(req.params.id, 10);
  if (!Number.isInteger(tokenId)) return res.status(404).json({ message: 'Token not found.' });
  try {
    const result = await query('DELETE FROM api_tokens WHERE id=$1 AND user_id=$2', [tokenId, req.user.id]);
    if (result.rowCount === 0) return res.status(404).json({ message: 'Token not found.' });
    console.log(`api token revoked user=${req.user.id} token=${tokenId}`);
    res.json({ message: 'Token revoked.' });
  } catch (err) {
    console.error('Revoke token error:', err.message);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── USERS (admin) ─────────────────────────────────────────────────────────────
app.get('/api/users', isAuthenticated, isAdmin, async (req, res) => {
  try {
    const result = await query(`
      SELECT u.id, u.name, u.email, u.role, u.storage_quota, u.created_at,
             COALESCE(SUM(a.file_size), 0)::BIGINT AS disk_usage
      FROM users u
      LEFT JOIN game_attachments a ON a.user_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at
    `);
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/users', isAuthenticated, isAdmin, async (req, res) => {
  const { name, email, role } = req.body;
  if (!name || !email) return res.status(400).json({ message: 'Name and email are required.' });
  try {
    const tempPassword = crypto.randomBytes(8).toString('hex');
    const hash = await bcrypt.hash(tempPassword, 12);
    const result = await query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role`,
      [name, email, hash, role || 'Normal User']
    );
    res.status(201).json({ ...result.rows[0], tempPassword });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'Username or email already exists.' });
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/users/:id', isAuthenticated, isAdmin, async (req, res) => {
  const { id } = req.params;
  if (parseInt(id) === req.user.id) return res.status(400).json({ message: 'Cannot delete your own account.' });
  try {
    const result = await query('DELETE FROM users WHERE id=$1 RETURNING id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'User deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/users/:id/password', isAuthenticated, requireSession, async (req, res) => {
  const { id } = req.params;
  const { currentPassword, newPassword } = req.body;
  if (req.user.role !== 'Admin' && parseInt(id) !== req.user.id) {
    return res.status(403).json({ message: 'Forbidden.' });
  }
  if (!newPassword || newPassword.length < 8) return res.status(400).json({ message: 'New password must be at least 8 characters.' });
  try {
    const result = await query('SELECT password_hash FROM users WHERE id=$1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    const user = result.rows[0];
    if (req.user.role !== 'Admin') {
      const match = await bcrypt.compare(currentPassword, user.password_hash);
      if (!match) return res.status(401).json({ message: 'Current password is incorrect.' });
    }
    const hash = await bcrypt.hash(newPassword, 12);
    await query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, id]);
    res.json({ message: 'Password updated.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.get('/api/users/:id/export', isAuthenticated, isAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const userResult = await query('SELECT id, name, email FROM users WHERE id=$1', [id]);
    if (userResult.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    const user = userResult.rows[0];

    const gamesResult = await query(
      `SELECT g.*,
        COALESCE(
          json_agg(
            jsonb_build_object(
              'id',         p.id,
              'platform',   p.platform,
              'label',      p.label,
              'status',     p.status,
              'rating',     p.rating,
              'created_at', p.created_at,
              'updated_at', p.updated_at,
              'sessions',   COALESCE((
                SELECT json_agg(s.* ORDER BY s.start_date, s.created_at)
                FROM playthrough_sessions s
                WHERE s.playthrough_id = p.id
              ), '[]')
            ) ORDER BY p.created_at
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) AS playthroughs
      FROM games g
      LEFT JOIN playthroughs p ON p.game_id = g.id AND p.user_id = g.user_id
      WHERE g.user_id = $1
      GROUP BY g.id
      ORDER BY g.updated_at DESC`,
      [user.id]
    );

    const payload = { user: { id: user.id, name: user.name, email: user.email }, games: gamesResult.rows };
    const filename = `grimoire-export-${user.name}-${new Date().toISOString().slice(0, 10)}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});


app.patch('/api/users/:id/email', isAuthenticated, isAdmin, async (req, res) => {
  const { id } = req.params;
  const { email } = req.body;
  if (!email) return res.status(400).json({ message: 'Email is required.' });
  try {
    const result = await query(
      'UPDATE users SET email=$1 WHERE id=$2 RETURNING id',
      [email, parseInt(id)]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'Email updated.' });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'Email already in use.' });
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── GAMES ─────────────────────────────────────────────────────────────────────
app.get('/api/games', isAuthenticated, async (req, res) => {
  const { tag } = req.query;
  const userId = req.user.id;
  try {
    let q = `
      SELECT g.*,
        COALESCE(
          json_agg(
            jsonb_build_object(
              'id',         p.id,
              'platform',   p.platform,
              'label',      p.label,
              'status',     p.status,
              'rating',     p.rating,
              'created_at', p.created_at,
              'updated_at', p.updated_at,
              'sessions',   COALESCE((
                SELECT json_agg(s.* ORDER BY s.start_date, s.created_at)
                FROM playthrough_sessions s
                WHERE s.playthrough_id = p.id
              ), '[]')
            ) ORDER BY p.created_at
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) AS playthroughs
      FROM games g
      LEFT JOIN playthroughs p ON p.game_id = g.id AND p.user_id = g.user_id
      WHERE g.user_id = $1
    `;
    const params = [userId];
    if (tag && ['wishlist', 'backlog', 'favorite', 'dropped'].includes(tag)) {
      q += ` AND g.tag = $2`;
      params.push(tag);
    }
    q += ` GROUP BY g.id ORDER BY g.updated_at DESC`;
    const result = await query(q, params);
    res.json(result.rows);
  } catch (err) {
    console.error('Error fetching games:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/games', isAuthenticated, async (req, res) => {
  const { igdb_id, title, cover_url, summary, genres, series, developer, publisher, time_to_beat, releases, tag, rating, aggregated_rating } = req.body;
  if (!title) return res.status(400).json({ message: 'Title is required.' });
  if (tag != null && !['wishlist', 'backlog', 'favorite', 'dropped'].includes(tag)) {
    return res.status(400).json({ message: 'Invalid tag.' });
  }
  const userId = req.user.id;
  try {
    const result = await query(
      `INSERT INTO games (user_id, igdb_id, title, cover_url, summary, genres, series, developer, publisher, time_to_beat, releases, tag, rating, aggregated_rating)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        userId, igdb_id || null, title, cover_url || null, summary || null,
        genres || [], series || null, developer || null, publisher || null,
        time_to_beat || null,
        releases ? JSON.stringify(releases) : null,
        tag || null,
        rating != null ? rating : null,
        aggregated_rating != null ? aggregated_rating : null,
      ]
    );
    res.status(201).json({ ...result.rows[0], playthroughs: [] });
  } catch (err) {
    console.error('Error creating game:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.get('/api/games/:id', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      `SELECT g.*,
        COALESCE(
          json_agg(
            jsonb_build_object(
              'id',         p.id,
              'platform',   p.platform,
              'label',      p.label,
              'status',     p.status,
              'rating',     p.rating,
              'created_at', p.created_at,
              'updated_at', p.updated_at,
              'sessions',   COALESCE((
                SELECT json_agg(s.* ORDER BY s.start_date, s.created_at)
                FROM playthrough_sessions s
                WHERE s.playthrough_id = p.id
              ), '[]')
            ) ORDER BY p.created_at
          ) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) AS playthroughs
      FROM games g
      LEFT JOIN playthroughs p ON p.game_id = g.id AND p.user_id = g.user_id
      WHERE g.id = $1 AND g.user_id = $2
      GROUP BY g.id`,
      [id, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/games/:id/fetch-ratings', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  try {
    const gameResult = await query(
      'SELECT igdb_id FROM games WHERE id=$1 AND user_id=$2',
      [id, userId]
    );
    if (gameResult.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    const { igdb_id } = gameResult.rows[0];
    if (!igdb_id) return res.status(400).json({ message: 'Game has no IGDB ID.' });

    const credResult = await query(
      'SELECT igdb_client_id, igdb_client_secret FROM users WHERE id=$1',
      [userId]
    ).catch(() => null);
    const clientId     = credResult?.rows[0]?.igdb_client_id     || null;
    const clientSecret = credResult?.rows[0]?.igdb_client_secret || null;
    if (!clientId || !clientSecret) {
      return res.status(400).json({ message: 'IGDB credentials not configured.' });
    }

    const token = await getIgdbToken(clientId, clientSecret, userId);
    const igdbRes = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'text/plain',
      },
      body: `fields rating, aggregated_rating; where id = ${igdb_id}; limit 1;`,
    });
    if (!igdbRes.ok) throw new Error('IGDB API error');
    const games = await igdbRes.json();
    if (!games.length) return res.status(404).json({ message: 'Game not found on IGDB.' });

    const g = games[0];
    const rating            = g.rating            != null ? Math.round(g.rating)            : null;
    const aggregated_rating = g.aggregated_rating != null ? Math.round(g.aggregated_rating) : null;

    await query(
      'UPDATE games SET rating=$1, aggregated_rating=$2, updated_at=NOW() WHERE id=$3 AND user_id=$4',
      [rating, aggregated_rating, id, userId]
    );
    res.json({ rating, aggregated_rating });
  } catch (err) {
    console.error('Fetch ratings error:', err);
    res.status(500).json({ message: 'Failed to fetch ratings from IGDB.' });
  }
});

app.put('/api/games/:id', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const { title, cover_url, summary, genres, series, developer, publisher, time_to_beat, releases, rating, aggregated_rating } = req.body;
  const userId = req.user.id;
  if (!title) return res.status(400).json({ message: 'Title is required.' });
  try {
    const result = await query(
      `UPDATE games SET title=$1, cover_url=$2, summary=$3, genres=$4, series=$5, developer=$6,
       publisher=$7, time_to_beat=$8, releases=$9, rating=$10, aggregated_rating=$11, updated_at=NOW()
       WHERE id=$12 AND user_id=$13 RETURNING *`,
      [title, cover_url || null, summary || null, genres || [], series || null, developer || null,
       publisher || null, time_to_beat || null, releases ? JSON.stringify(releases) : null,
       rating != null ? rating : null, aggregated_rating != null ? aggregated_rating : null,
       id, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/games/:id/tag', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const { tag } = req.body;
  const userId = req.user.id;
  if (tag !== null && !['wishlist', 'backlog', 'favorite', 'dropped'].includes(tag)) {
    return res.status(400).json({ message: 'Invalid tag.' });
  }
  try {
    const result = await query(
      'UPDATE games SET tag=$1, updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING id, tag',
      [tag, id, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/games/:id/remarks', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const { remarks, wishlist_remarks } = req.body;
  const userId = req.user.id;
  try {
    const result = await query(
      'UPDATE games SET remarks=$1, wishlist_remarks=$2, updated_at=NOW() WHERE id=$3 AND user_id=$4 RETURNING id, remarks, wishlist_remarks',
      [remarks ?? null, wishlist_remarks ?? null, id, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/games/:id', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  try {
    const result = await query('DELETE FROM games WHERE id=$1 AND user_id=$2 RETURNING id', [id, userId]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    res.json({ message: 'Game deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── PLAYTHROUGHS ──────────────────────────────────────────────────────────────
app.get('/api/games/:id/playthroughs', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  try {
    const gameCheck = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [id, userId]);
    if (gameCheck.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    const result = await query(
      `SELECT p.*,
              COALESCE(json_agg(s.* ORDER BY s.start_date, s.created_at) FILTER (WHERE s.id IS NOT NULL), '[]') AS sessions
       FROM playthroughs p
       LEFT JOIN playthrough_sessions s ON s.playthrough_id = p.id
       WHERE p.game_id=$1 AND p.user_id=$2
       GROUP BY p.id
       ORDER BY p.created_at`,
      [id, userId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/games/:id/playthroughs', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const { platform, status, label, rating } = req.body;
  const userId = req.user.id;
  if (!platform) return res.status(400).json({ message: 'Platform is required.' });
  const ptStatus = status || 'pend';
  if (!['playing', 'completed', 'pend', 'dropped'].includes(ptStatus)) {
    return res.status(400).json({ message: 'Invalid status.' });
  }
  // Personal satisfaction rating: continuous 1.0–5.0; defaults to 2.0 (Okay) when omitted.
  const ptRating = rating === undefined ? 2.0 : clampRating(rating);
  if (ptRating === null) return res.status(400).json({ message: 'Invalid rating.' });
  try {
    const gameCheck = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [id, userId]);
    if (gameCheck.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });

    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [id]);

    const result = await query(
      'INSERT INTO playthroughs (game_id, user_id, platform, status, label, rating) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [id, userId, platform, ptStatus, label || null, ptRating]
    );
    res.status(201).json({ ...result.rows[0], sessions: [] });
  } catch (err) {
    console.error('Error creating playthrough:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/playthroughs/:ptId', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const { platform, status, label, rating } = req.body;
  const userId = req.user.id;
  if (status && !['playing', 'completed', 'pend', 'dropped'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status.' });
  }
  let ptRating;
  if (rating !== undefined) {
    ptRating = clampRating(rating);
    if (ptRating === null) return res.status(400).json({ message: 'Invalid rating.' });
  }
  try {
    const existing = await query('SELECT * FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (existing.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });

    const pt = existing.rows[0];
    const result = await query(
      'UPDATE playthroughs SET platform=$1, status=$2, label=$3, rating=$4, updated_at=NOW() WHERE id=$5 RETURNING *',
      [platform ?? pt.platform, status ?? pt.status, label !== undefined ? label : pt.label, ptRating ?? pt.rating, ptId]
    );
    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [pt.game_id]);
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/playthroughs/:ptId', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      'DELETE FROM playthroughs WHERE id=$1 AND user_id=$2 RETURNING id, game_id',
      [ptId, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [result.rows[0].game_id]);
    res.json({ message: 'Playthrough deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── PLAYTHROUGH SESSIONS ──────────────────────────────────────────────────────
app.get('/api/playthroughs/:ptId/sessions', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const userId = req.user.id;
  try {
    const ptCheck = await query('SELECT id FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const result = await query(
      'SELECT * FROM playthrough_sessions WHERE playthrough_id=$1 ORDER BY start_date, created_at',
      [ptId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/playthroughs/:ptId/sessions', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const { start_date, end_date, status } = req.body;
  const userId = req.user.id;
  if (!start_date) return res.status(400).json({ message: 'start_date is required.' });
  const sessionStatus = status || 'playing';
  if (!['playing', 'completed', 'pend', 'dropped'].includes(sessionStatus)) {
    return res.status(400).json({ message: 'Invalid status.' });
  }
  try {
    const ptCheck = await query(
      'SELECT p.id, p.game_id FROM playthroughs p WHERE p.id=$1 AND p.user_id=$2',
      [ptId, userId]
    );
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const { game_id } = ptCheck.rows[0];

    const result = await query(
      'INSERT INTO playthrough_sessions (playthrough_id, user_id, start_date, end_date, status) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [ptId, userId, start_date, end_date || null, sessionStatus]
    );
    await query('UPDATE playthroughs SET status=$1, updated_at=NOW() WHERE id=$2', [sessionStatus, ptId]);
    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [game_id]);
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/playthroughs/:ptId/sessions/:sessionId', isAuthenticated, async (req, res) => {
  const { ptId, sessionId } = req.params;
  const { start_date, end_date, status } = req.body;
  const userId = req.user.id;
  if (status && !['playing', 'completed', 'pend', 'dropped'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status.' });
  }
  try {
    const ptCheck = await query(
      'SELECT p.id, p.game_id FROM playthroughs p WHERE p.id=$1 AND p.user_id=$2',
      [ptId, userId]
    );
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const { game_id } = ptCheck.rows[0];

    const existing = await query('SELECT * FROM playthrough_sessions WHERE id=$1 AND playthrough_id=$2', [sessionId, ptId]);
    if (existing.rows.length === 0) return res.status(404).json({ message: 'Session not found.' });
    const cur = existing.rows[0];

    const result = await query(
      'UPDATE playthrough_sessions SET start_date=$1, end_date=$2, status=$3, updated_at=NOW() WHERE id=$4 RETURNING *',
      [start_date ?? cur.start_date, end_date !== undefined ? end_date : cur.end_date, status ?? cur.status, sessionId]
    );

    const latestSession = await query(
      'SELECT status FROM playthrough_sessions WHERE playthrough_id=$1 ORDER BY start_date DESC, created_at DESC LIMIT 1',
      [ptId]
    );
    if (latestSession.rows.length > 0) {
      await query('UPDATE playthroughs SET status=$1, updated_at=NOW() WHERE id=$2', [latestSession.rows[0].status, ptId]);
    }
    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [game_id]);

    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/playthroughs/:ptId/sessions/:sessionId', isAuthenticated, async (req, res) => {
  const { ptId, sessionId } = req.params;
  const userId = req.user.id;
  try {
    const ptCheck = await query(
      'SELECT p.id, p.game_id FROM playthroughs p WHERE p.id=$1 AND p.user_id=$2',
      [ptId, userId]
    );
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const { game_id } = ptCheck.rows[0];

    const result = await query(
      'DELETE FROM playthrough_sessions WHERE id=$1 AND playthrough_id=$2 RETURNING id',
      [sessionId, ptId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Session not found.' });

    // Re-sync playthrough status after deletion
    const latestSession = await query(
      'SELECT status FROM playthrough_sessions WHERE playthrough_id=$1 ORDER BY start_date DESC, created_at DESC LIMIT 1',
      [ptId]
    );
    if (latestSession.rows.length > 0) {
      await query('UPDATE playthroughs SET status=$1, updated_at=NOW() WHERE id=$2', [latestSession.rows[0].status, ptId]);
    } else {
      await query('UPDATE playthroughs SET status=$1, updated_at=NOW() WHERE id=$2', ['pend', ptId]);
    }
    await query('UPDATE games SET updated_at=NOW() WHERE id=$1', [game_id]);

    res.json({ message: 'Session deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── CALENDAR ──────────────────────────────────────────────────────────────────
app.get('/api/calendar/sessions', isAuthenticated, async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await query(
      `SELECT s.id, s.playthrough_id, s.start_date, s.end_date, s.status,
              p.platform, p.game_id, p.rating,
              g.title AS game_title, g.cover_url, g.releases AS game_releases
       FROM playthrough_sessions s
       JOIN playthroughs p ON p.id = s.playthrough_id
       JOIN games g ON g.id = p.game_id
       WHERE s.user_id = $1
       ORDER BY s.start_date`,
      [userId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── NOTES (scoped to playthrough) ────────────────────────────────────────────
app.get('/api/playthroughs/:ptId/notes', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const userId = req.user.id;
  try {
    const ptCheck = await query('SELECT id FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });

    const result = await query(
      'SELECT content, updated_at FROM game_notes WHERE playthrough_id=$1 AND user_id=$2',
      [ptId, userId]
    );
    res.json(result.rows[0] || { content: '', updated_at: null });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.put('/api/playthroughs/:ptId/notes', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const { content } = req.body;
  const userId = req.user.id;
  try {
    const ptCheck = await query(
      'SELECT p.id, p.game_id FROM playthroughs p WHERE p.id=$1 AND p.user_id=$2',
      [ptId, userId]
    );
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const { game_id } = ptCheck.rows[0];

    const result = await query(
      `INSERT INTO game_notes (game_id, playthrough_id, user_id, content, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (playthrough_id, user_id) DO UPDATE SET content=$4, updated_at=NOW()
       RETURNING content, updated_at`,
      [game_id, ptId, userId, content || '']
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error saving notes:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── NOTE FILES (multi-file notes per playthrough) ────────────────────────────

// List note files for a playthrough (metadata only, no content)
app.get('/api/playthroughs/:ptId/note-files', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const userId = req.user.id;
  try {
    const ptCheck = await query('SELECT id FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });

    const result = await query(
      'SELECT id, title, updated_at, created_at FROM note_files WHERE playthrough_id=$1 AND user_id=$2 ORDER BY created_at',
      [ptId, userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error listing note files:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Create a new note file
app.post('/api/playthroughs/:ptId/note-files', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const { title } = req.body;
  const userId = req.user.id;
  try {
    const ptCheck = await query('SELECT id FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });

    const result = await query(
      `INSERT INTO note_files (playthrough_id, user_id, title, content)
       VALUES ($1, $2, $3, '') RETURNING id, title, updated_at, created_at`,
      [ptId, userId, title || 'Untitled']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error creating note file:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Get a single note file (with content)
app.get('/api/note-files/:fileId', isAuthenticated, async (req, res) => {
  const { fileId } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      'SELECT id, title, content, updated_at, created_at FROM note_files WHERE id=$1 AND user_id=$2',
      [fileId, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Note file not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Expands :icon[token] references in note markdown into ![token](url) images so the
// content renders in external viewers. Best-effort: returns the content unchanged if
// the game has no icon groups configured, or if anything goes wrong resolving them.
const expandNoteIcons = async (content, { gameId, userId, req }) => {
  if (!content.includes(':icon[')) return content;
  try {
    const settingResult = await query(
      'SELECT value FROM user_settings WHERE user_id=$1 AND key=$2',
      [userId, `note_icons_${gameId}`]
    );
    const groups = settingResult.rows[0]?.value;
    if (!Array.isArray(groups) || groups.length === 0) return content;

    const apiBase = process.env.API_PUBLIC_URL || `${req.protocol}://${req.headers.host}`;
    // Build token -> url map (mirrors frontend buildIconMap logic)
    const iconMap = {};
    const pad2 = (n) => String(n).padStart(2, '0');
    const slugify = (s) => (s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    groups.forEach(g => {
      const used = new Set();
      (g.icons || []).map((icon, i) => {
        const raw = typeof icon === 'string' ? { url: icon, name: '', code: pad2(i + 1) } : icon;
        const base = slugify(raw.code) || pad2(i + 1);
        let resolved = base; let k = 2;
        while (used.has(resolved)) { resolved = `${base}_${k}`; k++; }
        used.add(resolved);
        return { url: raw.url || '', resolved };
      }).forEach(({ url, resolved }) => {
        if (!url) return;
        const token = `${slugify(g.name)}_${resolved}`;
        const src = url.startsWith('http') ? url : `${apiBase}${url}`;
        iconMap[token] = src;
      });
    });
    return content.replace(/:icon\[([a-zA-Z0-9_]+)\]/g, (match, token) => {
      const src = iconMap[token.toLowerCase()];
      return src ? `![${token}](${src})` : match;
    });
  } catch {
    // Icon resolution is best-effort; serve raw content on any error
    return content;
  }
};

// Public raw endpoint — returns note file markdown content as plain text (no auth required).
// :icon[token] references are expanded to ![token](url) so they render in external viewers.
app.get('/api/note-files/:fileId/raw', async (req, res) => {
  const { fileId } = req.params;
  try {
    const result = await query(
      `SELECT nf.content, p.game_id, p.user_id
       FROM note_files nf
       JOIN playthroughs p ON p.id = nf.playthrough_id
       WHERE nf.id=$1`,
      [fileId]
    );
    if (result.rows.length === 0) return res.status(404).send('Not found.');

    const { game_id, user_id } = result.rows[0];
    const content = await expandNoteIcons(result.rows[0].content ?? '', { gameId: game_id, userId: user_id, req });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(content);
  } catch {
    res.status(500).send('Server error.');
  }
});

// Public raw endpoint for the README note of the game currently in focus — same
// output as /api/note-files/:fileId/raw, but resolved through the user's `in_focus`
// setting so the URL stays stable as focus moves between games.
// User resolution: the session cookie when present, otherwise ?user=<userName>
// (users.name is unique; matched exactly first, then case-insensitively).
// The note file is matched by title: 'README.md' preferred, plain 'README' accepted.
app.get('/api/focus/readme/raw', optionalBearer, async (req, res) => {
  try {
    let userId = null;
    if (req.auth?.type === 'token') userId = req.user.id;
    const token = userId == null ? req.cookies?.token : null;
    if (token) {
      try { userId = jwt.verify(token, process.env.JWT_SECRET).id; } catch { /* fall through to ?user= */ }
    }
    if (userId == null && req.query.user != null) {
      const name = String(req.query.user).trim();
      if (!name) return res.status(400).send('Invalid user.');
      const userResult = await query(
        `SELECT id FROM users WHERE lower(name)=lower($1)
         ORDER BY (name = $1) DESC LIMIT 1`,
        [name]
      );
      if (userResult.rows.length === 0) return res.status(404).send('User not found.');
      userId = userResult.rows[0].id;
    }
    if (userId == null) return res.status(401).send('Authentication required, or pass ?user=<userName>.');

    const focusResult = await query(
      "SELECT value FROM user_settings WHERE user_id=$1 AND key='in_focus'",
      [userId]
    );
    const focus = focusResult.rows[0]?.value;
    const ptId = Number(focus?.ptId);
    if (!Number.isInteger(ptId)) return res.status(404).send('No game is currently in focus.');

    const result = await query(
      `SELECT nf.content, p.game_id, p.user_id
       FROM note_files nf
       JOIN playthroughs p ON p.id = nf.playthrough_id
       WHERE nf.playthrough_id=$1 AND nf.user_id=$2 AND lower(nf.title) IN ('readme.md', 'readme')
       ORDER BY (lower(nf.title) = 'readme.md') DESC, nf.created_at
       LIMIT 1`,
      [ptId, userId]
    );
    if (result.rows.length === 0) return res.status(404).send('No README note for the focused game.');

    const { game_id, user_id } = result.rows[0];
    const content = await expandNoteIcons(result.rows[0].content ?? '', { gameId: game_id, userId: user_id, req });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(content);
  } catch (err) {
    console.error('Error serving focus README:', err);
    res.status(500).send('Server error.');
  }
});

// Update a note file (title and/or content)
app.put('/api/note-files/:fileId', isAuthenticated, async (req, res) => {
  const { fileId } = req.params;
  const { title, content } = req.body;
  const userId = req.user.id;
  try {
    const existing = await query(
      'SELECT id, title, content FROM note_files WHERE id=$1 AND user_id=$2',
      [fileId, userId]
    );
    if (existing.rows.length === 0) return res.status(404).json({ message: 'Note file not found.' });
    const cur = existing.rows[0];

    const result = await query(
      `UPDATE note_files SET title=$1, content=$2, updated_at=NOW()
       WHERE id=$3 AND user_id=$4
       RETURNING id, title, content, updated_at`,
      [
        title !== undefined ? title : cur.title,
        content !== undefined ? content : cur.content,
        fileId,
        userId,
      ]
    );
    res.json(result.rows[0]);
  } catch (err) {
    console.error('Error updating note file:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Delete a note file — also eagerly cleans up referenced notes-set attachments
app.delete('/api/note-files/:fileId', isAuthenticated, async (req, res) => {
  const { fileId } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      'DELETE FROM note_files WHERE id=$1 AND user_id=$2 RETURNING id, content',
      [fileId, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Note file not found.' });

    // Eager cleanup: find /uploads/... URLs referenced in the deleted note's content
    // and delete the matching attachment records + disk files.
    const content = result.rows[0].content || '';
    const urlPattern = /\/uploads\/games\/\d+\/notes\/[^\s)"']+/g;
    const referencedUrls = content.match(urlPattern) || [];
    if (referencedUrls.length > 0) {
      for (const url of referencedUrls) {
        const attResult = await query(
          'DELETE FROM game_attachments WHERE url=$1 AND user_id=$2 RETURNING file_path',
          [url, userId]
        );
        if (attResult.rows.length > 0) {
          const filePath = attResult.rows[0].file_path;
          fs.unlink(filePath, (err) => {
            if (err) console.error(`Failed to delete file ${filePath}:`, err);
          });
        }
      }
    }

    res.json({ message: 'Note file deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── ATTACHMENTS ───────────────────────────────────────────────────────────────

// List all attachments for a game, optionally filtered by set_type
app.get('/api/games/:gameId/attachments', isAuthenticated, async (req, res) => {
  const { gameId } = req.params;
  const { set } = req.query; // optional: 'maps' | 'notes'
  const userId = req.user.id;
  try {
    const gameCheck = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [gameId, userId]);
    if (gameCheck.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });

    let q = 'SELECT id, set_type, filename, original_name, mime_type, url, source, created_at FROM game_attachments WHERE game_id=$1 AND user_id=$2';
    const params = [gameId, userId];
    if (set && ['maps', 'notes', 'icons'].includes(set)) {
      q += ' AND set_type=$3';
      params.push(set);
    }
    q += ' ORDER BY created_at';

    const result = await query(q, params);
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Upload an attachment — multipart file upload
// POST /api/games/:gameId/attachments/:set  (set = 'maps' | 'notes' | 'icons')
app.post('/api/games/:gameId/attachments/:set', isAuthenticated, (req, res, next) => {
  // Validate set before multer runs so we don't write to a bad path
  if (!['maps', 'notes', 'icons'].includes(req.params.set)) {
    return res.status(400).json({ message: "set must be 'maps', 'notes' or 'icons'." });
  }
  // gameId goes into the upload directory path (multer destination) before the ownership
  // check, and Express decodes %2F in params: only plain ids reach the filesystem.
  if (!/^[1-9]\d{0,9}$/.test(req.params.gameId)) {
    return res.status(404).json({ message: 'Game not found.' });
  }
  next();
}, upload.single('file'), async (req, res) => {
  const { gameId, set } = req.params;
  const userId = req.user.id;
  let uploadedPath = req.file ? req.file.path : null; // follows the rename after the content check

  try {
    const gameCheck = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [gameId, userId]);
    if (gameCheck.rows.length === 0) {
      // Clean up uploaded file if game check fails
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ message: 'Game not found.' });
    }

    // ── Quota check helper (Normal Users only) ──
    const checkQuota = async (additionalBytes) => {
      if (req.user.role !== 'Normal User') return null;
      const [usageRes, quotaRes] = await Promise.all([
        query('SELECT COALESCE(SUM(file_size), 0)::BIGINT AS usage FROM game_attachments WHERE user_id=$1', [userId]),
        query('SELECT storage_quota FROM users WHERE id=$1', [userId]),
      ]);
      const currentUsage = parseInt(usageRes.rows[0].usage) || 0;
      const quota = parseInt(quotaRes.rows[0].storage_quota) || 5368709120;
      if (currentUsage + additionalBytes > quota) return quota - currentUsage;
      return null;
    };

    // ── Case 1: local file upload ──
    if (req.file) {
      // Content check: the stored type and extension come from the bytes, not the client.
      const checked = await finalizeUploadedFile(req.file.path);
      if (!checked.ok) {
        uploadedPath = null; // already deleted
        return res.status(checked.status).json({ message: checked.message });
      }
      uploadedPath = checked.filePath;
      const remaining = await checkQuota(req.file.size);
      if (remaining !== null) {
        fs.unlink(checked.filePath, () => {});
        return res.status(413).json({ message: `Storage quota exceeded. You have ${formatBytes(remaining)} remaining.` });
      }
      // ── icons set: stricter limits (2 MiB, 2048 px) on top of the general content check ──
      if (set === 'icons') {
        const check = req.file.size > ICON_MAX_BYTES
          ? { ok: false, status: 413, message: 'Icon is too large (max 2 MB).' }
          : checkIconImage(fs.readFileSync(checked.filePath));
        if (!check.ok) {
          fs.unlink(checked.filePath, () => {});
          uploadedPath = null;
          return res.status(check.status).json({ message: check.message });
        }
      }
      // ── end icons block ──
      const url = `/uploads/games/${gameId}/${set}/${checked.filename}`;
      const result = await query(
        `INSERT INTO game_attachments (game_id, user_id, set_type, filename, original_name, mime_type, file_path, url, source, file_size)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'upload',$9) RETURNING id, set_type, filename, original_name, mime_type, url, source, created_at`,
        [gameId, userId, set, checked.filename, req.file.originalname, checked.mime, checked.filePath, url, req.file.size]
      );
      return res.status(201).json(result.rows[0]);
    }

    // ── Case 2: URL fetch ──
    const { url: sourceUrl } = req.body;
    if (!sourceUrl) {
      return res.status(400).json({ message: 'Either a file or a url is required.' });
    }

    // SSRF-safe: public hosts only, pinned connection, size/time caps, sniffed image type.
    let fetched;
    try {
      fetched = await safeFetch(sourceUrl, { accept: 'image', maxBytes: set === 'icons' ? ICON_MAX_BYTES : UPLOAD_MAX_BYTES });
    } catch (err) {
      if (err instanceof SafeFetchError) return res.status(422).json({ message: err.message });
      throw err;
    }
    let { buffer, contentType } = fetched;
    // ── icons set: dimension/type check on the fetched bytes ──
    let iconExt = null;
    if (set === 'icons') {
      const check = checkIconImage(buffer);
      if (!check.ok) return res.status(check.status).json({ message: check.message });
      contentType = check.mime;
      iconExt = check.ext;
    }
    // ── end icons block ──
    const fileSize = buffer.byteLength;

    const remaining = await checkQuota(fileSize);
    if (remaining !== null) {
      return res.status(413).json({ message: `Storage quota exceeded. You have ${formatBytes(remaining)} remaining.` });
    }

    const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
    const ext = iconExt || extMap[contentType.split(';')[0].trim()] || '.jpg';
    const filename = `${crypto.randomUUID()}${ext}`;
    const dir = path.join(UPLOADS_ROOT, 'games', String(gameId), set);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, filename);

    fs.writeFileSync(filePath, buffer);

    const url = `/uploads/games/${gameId}/${set}/${filename}`;
    const originalName = path.basename(new URL(sourceUrl).pathname) || filename;

    const result = await query(
      `INSERT INTO game_attachments (game_id, user_id, set_type, filename, original_name, mime_type, file_path, url, source, file_size)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'url',$9) RETURNING id, set_type, filename, original_name, mime_type, url, source, created_at`,
      [gameId, userId, set, filename, originalName, contentType, filePath, url, fileSize]
    );
    return res.status(201).json(result.rows[0]);

  } catch (err) {
    if (uploadedPath) fs.unlink(uploadedPath, () => {});
    console.error('Error creating attachment:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Delete an attachment
// Notes-set: blocked if any note_file in the same game still references the URL.
// Maps-set:  always allowed (map record deletion handles this via the maps DELETE route).
app.delete('/api/attachments/:attachmentId', isAuthenticated, async (req, res) => {
  const { attachmentId } = req.params;
  const userId = req.user.id;
  try {
    const attResult = await query(
      'SELECT id, game_id, set_type, file_path, url FROM game_attachments WHERE id=$1 AND user_id=$2',
      [attachmentId, userId]
    );
    if (attResult.rows.length === 0) return res.status(404).json({ message: 'Attachment not found.' });
    const att = attResult.rows[0];

    // Reference check for notes set
    if (att.set_type === 'notes') {
      const refs = await query(
        `SELECT id FROM note_files
         WHERE user_id=$1
           AND playthrough_id IN (SELECT id FROM playthroughs WHERE game_id=$2)
           AND content LIKE $3`,
        [userId, att.game_id, `%${att.url}%`]
      );
      if (refs.rows.length > 0) {
        return res.status(409).json({
          message: 'This image is still referenced in one or more notes. Remove it from those notes first.',
        });
      }
    }

    // Icons set: blocked while a map pin type uses the image as its icon
    if (att.set_type === 'icons') {
      const used = await query(
        `SELECT 1 FROM map_categories WHERE user_id=$1 AND game_id=$2 AND icon = 'att:' || $3::text LIMIT 1`,
        [userId, att.game_id, att.id]
      );
      if (used.rows.length > 0) {
        return res.status(409).json({
          message: "This image is the icon of a map pin type. Change that type's icon first.",
        });
      }
    }

    await query('DELETE FROM game_attachments WHERE id=$1', [attachmentId]);
    fs.unlink(att.file_path, (err) => {
      if (err) console.error(`Failed to delete file ${att.file_path}:`, err);
    });

    res.json({ message: 'Attachment deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── Unused attachments (settings cleanup) ─────────────────────────────────────
// A notes/maps image of this game is unused when no map uses it as its image and
// its URL appears nowhere a page could still show it: any of the user's notes,
// map pins, games, bulletin posts or settings. Rows are matched as whole-row text
// so a column added later is covered too. Preset icons ('icons') are left alone.
// NOTE: if 'icons' is ever included here, map_categories.icon = 'att:' || a.id must become a
// NOT EXISTS: that reference holds an id, not a URL, so the strpos(... a.url) checks can't see it.
const UNUSED_ATTACHMENT_WHERE = `
  a.game_id = $1 AND a.user_id = $2 AND a.set_type IN ('notes', 'maps')
  AND NOT EXISTS (SELECT 1 FROM game_maps m WHERE m.attachment_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM note_files n WHERE n.user_id = a.user_id AND strpos(n.content, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM map_pins p JOIN game_maps m ON m.id = p.map_id
                  WHERE m.user_id = a.user_id AND strpos(p::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM games g WHERE strpos(g::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM bulletin_posts b WHERE strpos(b::text, a.url) > 0)
  AND NOT EXISTS (SELECT 1 FROM user_settings us WHERE us.user_id = a.user_id AND strpos(us.value::text, a.url) > 0)
`;

app.get('/api/games/:gameId/attachments/unused', isAuthenticated, async (req, res) => {
  try {
    const result = await query(
      `SELECT a.id, a.set_type, a.original_name, a.url, a.file_size, a.created_at
       FROM game_attachments a WHERE ${UNUSED_ATTACHMENT_WHERE}
       ORDER BY a.set_type, a.created_at`,
      [req.params.gameId, req.user.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Deletes the given attachments — only those still unused at this moment, so an
// image put back into a note since the scan is kept.
app.delete('/api/games/:gameId/attachments/unused', isAuthenticated, async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
  if (ids.length === 0) return res.status(400).json({ message: 'ids must be a non-empty array.' });
  try {
    const result = await query(
      `DELETE FROM game_attachments a WHERE ${UNUSED_ATTACHMENT_WHERE} AND a.id = ANY($3::int[])
       RETURNING a.file_path, a.file_size`,
      [req.params.gameId, req.user.id, ids]
    );
    let freed = 0;
    for (const { file_path: filePath, file_size: size } of result.rows) {
      freed += Number(size) || 0;
      if (!path.resolve(filePath).startsWith(UPLOADS_ROOT + path.sep)) continue;
      fs.unlink(filePath, (err) => {
        if (err) console.error(`Failed to delete file ${filePath}:`, err);
      });
    }
    res.json({ deleted: result.rows.length, freed, kept: ids.length - result.rows.length });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── MAPS (scoped to playthrough) ──────────────────────────────────────────────

// List maps — joins attachment to return the image URL (no more base64)
app.get('/api/playthroughs/:ptId/maps', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const userId = req.user.id;
  try {
    const ptCheck = await query('SELECT id FROM playthroughs WHERE id=$1 AND user_id=$2', [ptId, userId]);
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });

    const result = await query(
      `SELECT m.id, m.name, m.parent_map_id, m.layer_order, m.created_at, m.updated_at, a.url AS image_url, a.mime_type AS image_mime
       FROM game_maps m
       LEFT JOIN game_attachments a ON a.id = m.attachment_id
       WHERE m.playthrough_id=$1 AND m.user_id=$2
       ORDER BY m.created_at`,
      [ptId, userId]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Create map — expects attachment_id (client uploads file first via /api/games/:gameId/attachments/maps)
app.post('/api/playthroughs/:ptId/maps', isAuthenticated, async (req, res) => {
  const { ptId } = req.params;
  const { name, attachment_id } = req.body;
  const userId = req.user.id;
  if (!name || !attachment_id) {
    return res.status(400).json({ message: 'name and attachment_id are required.' });
  }
  try {
    const ptCheck = await query(
      'SELECT p.id, p.game_id FROM playthroughs p WHERE p.id=$1 AND p.user_id=$2',
      [ptId, userId]
    );
    if (ptCheck.rows.length === 0) return res.status(404).json({ message: 'Playthrough not found.' });
    const { game_id } = ptCheck.rows[0];

    // Verify attachment belongs to this game and is maps-set
    const attCheck = await query(
      "SELECT id, url, mime_type FROM game_attachments WHERE id=$1 AND game_id=$2 AND user_id=$3 AND set_type='maps'",
      [attachment_id, game_id, userId]
    );
    if (attCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Attachment not found or does not belong to this game.' });
    }

    const result = await query(
      `INSERT INTO game_maps (game_id, playthrough_id, user_id, attachment_id, name)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, parent_map_id, layer_order, created_at, updated_at`,
      [game_id, ptId, userId, attachment_id, name]
    );

    res.status(201).json({
      ...result.rows[0],
      image_url: attCheck.rows[0].url,
      image_mime: attCheck.rows[0].mime_type,
    });
  } catch (err) {
    console.error('Error creating map:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Move a map between base/floor roles and reorder floors. Body: { parentId, position? }
app.patch('/api/maps/:mapId/layer', isAuthenticated, async (req, res) => {
  const mapId = parseId(req.params.mapId);
  if (mapId === null) return res.status(404).json({ message: 'Map not found.' });
  const v = validateLayerInput(req.body);
  if (!v.ok) return res.status(400).json({ message: v.error });
  try {
    const r = await withTransaction((c) => moveMapLayer(c, {
      userId: req.user.id, mapId, parentId: v.value.parentId, position: v.value.position,
    }));
    res.status(r.status).json(r.body);
  } catch (err) {
    console.error('Error moving map layer:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Update a map: rename and/or swap its image — swaps the attachment, optionally re-fits pin positions.
// Body: { name?, attachment_id?, pins?: [{ id, x_percent, y_percent }] } (at least one of name / attachment_id)
// The old attachment (file + record) is cleaned up when no other map references it.
app.patch('/api/maps/:mapId', isAuthenticated, async (req, res) => {
  const { mapId } = req.params;
  const { attachment_id, pins } = req.body || {};
  const userId = req.user.id;
  let newName = null;
  if (req.body && req.body.name !== undefined) {
    newName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (newName.length < 1 || newName.length > 100) {
      return res.status(400).json({ message: 'name must be 1-100 characters.' });
    }
  }
  if (!attachment_id && newName === null) {
    return res.status(400).json({ message: 'name or attachment_id is required.' });
  }
  try {
    const mapResult = await query(
      'SELECT id, game_id, attachment_id FROM game_maps WHERE id=$1 AND user_id=$2',
      [mapId, userId]
    );
    if (mapResult.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    const { game_id, attachment_id: oldAttachmentId } = mapResult.rows[0];

    if (!attachment_id) {
      await query('UPDATE game_maps SET name=$1, updated_at=NOW() WHERE id=$2 AND user_id=$3', [newName, mapId, userId]);
      return res.json({ id: Number(mapId), name: newName });
    }

    // Verify the new attachment belongs to this game and is maps-set
    const attCheck = await query(
      "SELECT id, url, mime_type FROM game_attachments WHERE id=$1 AND game_id=$2 AND user_id=$3 AND set_type='maps'",
      [attachment_id, game_id, userId]
    );
    if (attCheck.rows.length === 0) {
      return res.status(404).json({ message: 'Attachment not found or does not belong to this game.' });
    }

    if (newName !== null) {
      await query('UPDATE game_maps SET name=$1 WHERE id=$2 AND user_id=$3', [newName, mapId, userId]);
    }
    await query('UPDATE game_maps SET attachment_id=$1, updated_at=NOW() WHERE id=$2 AND user_id=$3', [attachment_id, mapId, userId]);

    // Re-fit pins to the new image dimensions (computed client-side)
    if (Array.isArray(pins)) {
      for (const p of pins) {
        if (p == null || p.id == null || p.x_percent == null || p.y_percent == null) continue;
        await query(
          'UPDATE map_pins SET x_percent=$1, y_percent=$2 WHERE id=$3 AND map_id=$4',
          [p.x_percent, p.y_percent, p.id, mapId]
        );
      }
    }

    // Clean up the previous attachment if it's now orphaned (no other map uses it)
    if (oldAttachmentId && oldAttachmentId !== attachment_id) {
      const stillUsed = await query(
        'SELECT 1 FROM game_maps WHERE attachment_id=$1 LIMIT 1',
        [oldAttachmentId]
      );
      if (stillUsed.rows.length === 0) {
        const oldAtt = await query('SELECT file_path FROM game_attachments WHERE id=$1', [oldAttachmentId]);
        await query('DELETE FROM game_attachments WHERE id=$1', [oldAttachmentId]);
        const oldPath = oldAtt.rows[0]?.file_path;
        if (oldPath) {
          fs.unlink(oldPath, (err) => {
            if (err) console.error(`Failed to delete map file ${oldPath}:`, err);
          });
        }
      }
    }

    res.json({
      id: Number(mapId),
      ...(newName !== null && { name: newName }),
      image_url: attCheck.rows[0].url,
      image_mime: attCheck.rows[0].mime_type,
    });
  } catch (err) {
    console.error('Error updating map image:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Get a single map — returns image_url instead of base64 blob
app.get('/api/maps/:mapId', isAuthenticated, async (req, res) => {
  const { mapId } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      `SELECT m.id, m.name, m.parent_map_id, m.layer_order, m.game_id, m.playthrough_id, m.created_at, m.updated_at,
              a.url AS image_url, a.mime_type AS image_mime
       FROM game_maps m
       LEFT JOIN game_attachments a ON a.id = m.attachment_id
       WHERE m.id=$1 AND m.user_id=$2`,
      [mapId, userId]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Delete map — eagerly deletes the attachment record + disk file
app.delete('/api/maps/:mapId', isAuthenticated, async (req, res) => {
  const { mapId } = req.params;
  const userId = req.user.id;
  try {
    // Fetch map + attachment info before deleting
    const mapResult = await query(
      'SELECT m.id, a.id AS att_id, a.file_path FROM game_maps m LEFT JOIN game_attachments a ON a.id = m.attachment_id WHERE m.id=$1 AND m.user_id=$2',
      [mapId, userId]
    );
    if (mapResult.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    const { att_id, file_path } = mapResult.rows[0];

    // Delete map (cascades to map_pins)
    await query('DELETE FROM game_maps WHERE id=$1 AND user_id=$2', [mapId, userId]);

    // Eagerly clean up the attachment
    if (att_id) {
      await query('DELETE FROM game_attachments WHERE id=$1', [att_id]);
      if (file_path) {
        fs.unlink(file_path, (err) => {
          if (err) console.error(`Failed to delete map file ${file_path}:`, err);
        });
      }
    }

    res.json({ message: 'Map deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── PINS ──────────────────────────────────────────────────────────────────────
app.get('/api/maps/:mapId/pins', isAuthenticated, async (req, res) => {
  const { mapId } = req.params;
  const userId = req.user.id;
  try {
    const mapCheck = await query('SELECT id FROM game_maps WHERE id=$1 AND user_id=$2', [mapId, userId]);
    if (mapCheck.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    const result = await query('SELECT * FROM map_pins WHERE map_id=$1 ORDER BY created_at', [mapId]);
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// All pins of a game's maps in one request (same row shape as the per-map list).
app.get('/api/games/:gameId/map-pins', isAuthenticated, async (req, res) => {
  const gameId = parseId(req.params.gameId);
  if (gameId === null) return res.status(404).json({ message: 'Game not found.' });
  try {
    const game = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [gameId, req.user.id]);
    if (game.rows.length === 0) return res.status(404).json({ message: 'Game not found.' });
    const result = await query(
      `SELECT p.* FROM map_pins p JOIN game_maps m ON m.id = p.map_id
        WHERE m.game_id = $1 AND m.user_id = $2 ORDER BY p.map_id, p.created_at`,
      [gameId, req.user.id]
    );
    res.json(result.rows);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Loads a pin type for a pin write: must belong to the user and the map's game.
async function loadPinCategory(categoryId, userId, gameId) {
  const r = await query('SELECT * FROM map_categories WHERE id=$1 AND user_id=$2 AND game_id=$3', [categoryId, userId, gameId]);
  return r.rows[0] || null;
}

app.post('/api/maps/:mapId/pins', isAuthenticated, async (req, res) => {
  const { mapId } = req.params;
  const { x_percent, y_percent, label, description, color } = req.body;
  const userId = req.user.id;
  if (x_percent == null || y_percent == null || !label) {
    return res.status(400).json({ message: 'x_percent, y_percent, and label are required.' });
  }
  try {
    const mapCheck = await query('SELECT id, game_id FROM game_maps WHERE id=$1 AND user_id=$2', [mapId, userId]);
    if (mapCheck.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    // Optional pin type: colour is derived from it (the client's colour is ignored).
    let categoryId = null;
    if (color != null && !isValidPinStyle(color)) return res.status(400).json({ message: 'Unknown pin color.' });
    let pinColor = color || 'blue';
    if (req.body.category_id != null) {
      const cid = typeof req.body.category_id === 'number' ? parseId(req.body.category_id) : null;
      const cat = cid === null ? null : await loadPinCategory(cid, userId, mapCheck.rows[0].game_id);
      if (!cat) return res.status(400).json({ message: 'Unknown pin type.' });
      categoryId = cat.id;
      pinColor = styleString(cat);
    }
    const result = await query(
      'INSERT INTO map_pins (map_id, x_percent, y_percent, label, description, color, category_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [mapId, x_percent, y_percent, label, description || null, pinColor, categoryId]
    );
    await query('UPDATE game_maps SET updated_at=NOW() WHERE id=$1', [mapId]);
    res.status(201).json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.put('/api/maps/:mapId/pins/:pinId', isAuthenticated, async (req, res) => {
  const { mapId, pinId } = req.params;
  const { label, description, color, x_percent, y_percent, found } = req.body;
  const userId = req.user.id;
  try {
    const mapCheck = await query('SELECT id, game_id FROM game_maps WHERE id=$1 AND user_id=$2', [mapId, userId]);
    if (mapCheck.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });

    // Pin type: key absent keeps it, null un-links, an id sets it. A categorised pin's colour is
    // always derived from its type (the client's colour is ignored).
    const cur = await query('SELECT category_id, color FROM map_pins WHERE id=$1 AND map_id=$2', [pinId, mapId]);
    if (cur.rows.length === 0) return res.status(404).json({ message: 'Pin not found.' });
    const hasKey = Object.prototype.hasOwnProperty.call(req.body, 'category_id');
    const plan = resolvePinCategoryUpdate(hasKey, req.body.category_id, cur.rows[0].category_id);
    if (!plan.ok) return res.status(400).json({ message: plan.error });
    if (color != null && color !== cur.rows[0].color && !isValidPinStyle(color)) return res.status(400).json({ message: 'Unknown pin color.' });
    let pinColor = color || 'blue';
    if (plan.categoryId !== null) {
      const cat = await loadPinCategory(plan.categoryId, userId, mapCheck.rows[0].game_id);
      if (!cat) {
        if (plan.action === 'set') return res.status(400).json({ message: 'Unknown pin type.' });
        // 'keep' and the type vanished concurrently: treat as uncategorised
        plan.categoryId = null;
      } else {
        pinColor = styleString(cat);
      }
    }

    // Build SET clause dynamically so partial updates work
    const fields = ['label=$1', 'description=$2', 'color=$3', 'category_id=$4'];
    const values = [label, description || null, pinColor, plan.categoryId];

    if (x_percent != null) { fields.push(`x_percent=$${values.length + 1}`); values.push(x_percent); }
    if (y_percent != null) { fields.push(`y_percent=$${values.length + 1}`); values.push(y_percent); }
    if (found      != null) { fields.push(`found=$${values.length + 1}`);     values.push(!!found); }

    values.push(pinId, mapId);
    const result = await query(
      `UPDATE map_pins SET ${fields.join(', ')} WHERE id=$${values.length - 1} AND map_id=$${values.length} RETURNING *`,
      values
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Pin not found.' });
    await query('UPDATE game_maps SET updated_at=NOW() WHERE id=$1', [mapId]);
    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/maps/:mapId/pins/:pinId', isAuthenticated, async (req, res) => {
  const { mapId, pinId } = req.params;
  const userId = req.user.id;
  try {
    const mapCheck = await query('SELECT id FROM game_maps WHERE id=$1 AND user_id=$2', [mapId, userId]);
    if (mapCheck.rows.length === 0) return res.status(404).json({ message: 'Map not found.' });
    const result = await query('DELETE FROM map_pins WHERE id=$1 AND map_id=$2 RETURNING id', [pinId, mapId]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'Pin not found.' });
    await query('UPDATE game_maps SET updated_at=NOW() WHERE id=$1', [mapId]);
    res.json({ message: 'Pin deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── MAP PIN TYPES (categories) ────────────────────────────────────────────────
const MAX_CATEGORIES_PER_GAME = 200;

async function ownedGame(gameId, userId) {
  if (gameId === null) return false;
  const r = await query('SELECT id FROM games WHERE id=$1 AND user_id=$2', [gameId, userId]);
  return r.rows.length > 0;
}

// An 'att:<id>' icon must be an image of this user's `icons` set for this game.
async function iconAttachmentOk(icon, userId, gameId) {
  const attId = iconAttachmentId(icon);
  if (attId === null) return true;
  const r = await query(
    "SELECT 1 FROM game_attachments WHERE id=$1 AND user_id=$2 AND game_id=$3 AND set_type='icons'",
    [attId, userId, gameId]
  );
  return r.rows.length > 0;
}

app.get('/api/games/:gameId/map-categories', isAuthenticated, async (req, res) => {
  const gameId = parseId(req.params.gameId);
  try {
    if (!(await ownedGame(gameId, req.user.id))) return res.status(404).json({ message: 'Game not found.' });
    res.json(await selectCategories({ query }, { userId: req.user.id, gameId }));
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/games/:gameId/map-categories', isAuthenticated, async (req, res) => {
  const gameId = parseId(req.params.gameId);
  const userId = req.user.id;
  try {
    if (!(await ownedGame(gameId, userId))) return res.status(404).json({ message: 'Game not found.' });
    const v = validateCategoryInput(req.body);
    if (!v.ok) return res.status(400).json({ message: v.errors.join(' '), errors: v.errors });
    const c = v.value;
    if (!(await iconAttachmentOk(c.icon, userId, gameId))) {
      return res.status(400).json({ message: 'Icon image not found in this game\'s icons.' });
    }
    const id = await withTransaction(async (client) => {
      // Serialise concurrent creates for one game so the cap and sort_order hold.
      await client.query('SELECT id FROM games WHERE id=$1 FOR UPDATE', [gameId]);
      const cnt = await client.query(
        'SELECT COUNT(*)::int AS n, COALESCE(MAX(sort_order), 0)::int AS m FROM map_categories WHERE user_id=$1 AND game_id=$2',
        [userId, gameId]
      );
      if (cnt.rows[0].n >= MAX_CATEGORIES_PER_GAME) return null;
      const ins = await client.query(
        `INSERT INTO map_categories (user_id, game_id, label, group_name, color, icon, trackable, min_zoom, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [userId, gameId, c.label, c.group_name, c.color, c.icon, c.trackable, c.min_zoom, cnt.rows[0].m + 1]
      );
      return ins.rows[0].id;
    });
    if (id === null) {
      return res.status(409).json({ message: `A game can have at most ${MAX_CATEGORIES_PER_GAME} pin types.` });
    }
    const rows = await selectCategories({ query }, { userId, gameId, id });
    res.status(201).json(rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Declared before /:id routes is unnecessary (different path shapes), but kept near its siblings.
app.put('/api/games/:gameId/map-categories/order', isAuthenticated, async (req, res) => {
  const gameId = parseId(req.params.gameId);
  const userId = req.user.id;
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((i) => parseId(i) !== null && typeof i === 'number')) {
    return res.status(400).json({ message: 'ids must be an array of up to 500 integers.' });
  }
  try {
    if (!(await ownedGame(gameId, userId))) return res.status(404).json({ message: 'Game not found.' });
    await withTransaction(async (client) => {
      const cur = await client.query(
        'SELECT id FROM map_categories WHERE user_id=$1 AND game_id=$2 ORDER BY sort_order, id FOR UPDATE',
        [userId, gameId]
      );
      const owned = new Set(cur.rows.map((r) => r.id));
      const seen = new Set();
      const ordered = [];
      for (const i of ids) if (owned.has(i) && !seen.has(i)) { seen.add(i); ordered.push(i); }
      for (const r of cur.rows) if (!seen.has(r.id)) ordered.push(r.id);
      if (ordered.length > 0) {
        await client.query(
          `UPDATE map_categories c SET sort_order = o.ord
             FROM unnest($1::int[]) WITH ORDINALITY AS o(id, ord)
            WHERE c.id = o.id AND c.user_id = $2 AND c.game_id = $3`,
          [ordered, userId, gameId]
        );
      }
    });
    res.json(await selectCategories({ query }, { userId, gameId }));
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.patch('/api/map-categories/:id', isAuthenticated, async (req, res) => {
  const id = parseId(req.params.id);
  const userId = req.user.id;
  if (id === null) return res.status(404).json({ message: 'Pin type not found.' });
  const v = validateCategoryInput(req.body, { partial: true });
  if (!v.ok) return res.status(400).json({ message: v.errors.join(' '), errors: v.errors });
  try {
    const cur = await query('SELECT id, game_id FROM map_categories WHERE id=$1 AND user_id=$2', [id, userId]);
    if (cur.rows.length === 0) return res.status(404).json({ message: 'Pin type not found.' });
    const gameId = cur.rows[0].game_id;
    if (v.value.icon !== undefined && !(await iconAttachmentOk(v.value.icon, userId, gameId))) {
      return res.status(400).json({ message: 'Icon image not found in this game\'s icons.' });
    }
    const keys = Object.keys(v.value); // validated allowlist, safe as column names
    const sets = keys.map((k, i) => `${k}=$${i + 1}`);
    const vals = keys.map((k) => v.value[k]);
    const found = await withTransaction(async (client) => {
      const upd = await client.query(
        `UPDATE map_categories SET ${sets.join(', ')} WHERE id=$${keys.length + 1} AND user_id=$${keys.length + 2} RETURNING *`,
        [...vals, id, userId]
      );
      if (upd.rows.length === 0) return false;
      if (v.value.color !== undefined || v.value.icon !== undefined) {
        await restyleCategoryPins(client, id, styleString(upd.rows[0]));
      }
      return true;
    });
    if (!found) return res.status(404).json({ message: 'Pin type not found.' });
    const rows = await selectCategories({ query }, { userId, gameId, id });
    res.json(rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.delete('/api/map-categories/:id', isAuthenticated, async (req, res) => {
  const id = parseId(req.params.id);
  const userId = req.user.id;
  if (id === null) return res.status(404).json({ message: 'Pin type not found.' });
  try {
    const out = await withTransaction(async (client) => {
      const cnt = await client.query(
        `SELECT COUNT(p.id)::int AS n FROM map_categories c LEFT JOIN map_pins p ON p.category_id = c.id
          WHERE c.id=$1 AND c.user_id=$2 GROUP BY c.id`,
        [id, userId]
      );
      if (cnt.rows.length === 0) return null;
      await client.query('DELETE FROM map_categories WHERE id=$1 AND user_id=$2', [id, userId]);
      return cnt.rows[0].n;
    });
    if (out === null) return res.status(404).json({ message: 'Pin type not found.' });
    res.json({ uncategorised: out });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/map-categories/:id/adopt', isAuthenticated, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(404).json({ message: 'Pin type not found.' });
  try {
    const r = await adoptUncategorisedPins({ query }, { userId: req.user.id, categoryId: id });
    if (r.notFound) return res.status(404).json({ message: 'Pin type not found.' });
    if (r.imageIcon) return res.status(400).json({ message: 'Pins can\'t be adopted into a type with an image icon.' });
    res.json({ adopted: r.adopted });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── USER SETTINGS ─────────────────────────────────────────────────────────────
app.get('/api/settings/:key', isAuthenticated, async (req, res) => {
  const { key } = req.params;
  const userId = req.user.id;
  try {
    const result = await query(
      'SELECT value FROM user_settings WHERE user_id=$1 AND key=$2',
      [userId, key]
    );
    res.json(result.rows[0]?.value ?? null);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

app.put('/api/settings/:key', isAuthenticated, async (req, res) => {
  const { key } = req.params;
  const { value } = req.body;
  const userId = req.user.id;
  if (value === undefined) return res.status(400).json({ message: 'value is required.' });
  try {
    const result = await query(
      `INSERT INTO user_settings (user_id, key, value, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, key) DO UPDATE SET value=$3, updated_at=NOW()
       RETURNING value`,
      [userId, key, JSON.stringify(value)]
    );
    res.json(result.rows[0].value);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── BULLETIN POSTS ────────────────────────────────────────────────────────────
// GET  /api/bulletin         — public, list all posts (newest first)
// POST /api/bulletin         — authenticated, publish a note file
// DELETE /api/bulletin/:id   — admin OR post owner

app.get('/api/bulletin', async (req, res) => {
  try {
    const result = await query(
      `SELECT bp.id, bp.title, bp.cover_url, bp.created_at,

              bp.note_file_id, bp.game_id, bp.user_id,
              u.name AS author_name,
              g.title AS game_title
       FROM bulletin_posts bp
       JOIN users u ON u.id = bp.user_id
       JOIN games g ON g.id = bp.game_id
       ORDER BY bp.created_at DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error listing bulletin posts:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

app.post('/api/bulletin', isAuthenticated, async (req, res) => {
  const { note_file_id } = req.body;
  const userId = req.user.id;
  if (!note_file_id) return res.status(400).json({ message: 'note_file_id is required.' });
  try {
    const fileResult = await query(
      `SELECT nf.id, nf.title, nf.playthrough_id,
              p.game_id,
              g.cover_url
       FROM note_files nf
       JOIN playthroughs p ON p.id = nf.playthrough_id
       JOIN games g ON g.id = p.game_id
       WHERE nf.id = $1 AND nf.user_id = $2`,
      [note_file_id, userId]
    );
    if (fileResult.rows.length === 0) return res.status(404).json({ message: 'Note file not found.' });
    const nf = fileResult.rows[0];

    const existing = await query(
      'SELECT id FROM bulletin_posts WHERE note_file_id=$1',
      [note_file_id]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: 'This note is already published to the bulletin.' });
    }

    const result = await query(
      `INSERT INTO bulletin_posts (note_file_id, user_id, game_id, title, cover_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, title, cover_url, created_at, note_file_id, game_id, user_id`,
      [note_file_id, userId, nf.game_id, nf.title, nf.cover_url]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error publishing bulletin post:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// Admin OR the post owner can delete
app.delete('/api/bulletin/:id', isAuthenticated, async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  const isAdmin = req.user.role === 'Admin' && req.auth?.type === 'session';
  try {
    const check = await query('SELECT user_id FROM bulletin_posts WHERE id=$1', [id]);
    if (check.rows.length === 0) return res.status(404).json({ message: 'Post not found.' });

    if (!isAdmin && check.rows[0].user_id !== userId) {
      return res.status(403).json({ message: 'Forbidden.' });
    }
    await query('DELETE FROM bulletin_posts WHERE id=$1', [id]);
    res.json({ message: 'Post deleted.' });
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

// Public — anyone can read a published post's content
app.get('/api/bulletin/:id/content', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await query(
      `SELECT nf.content, nf.title, p.platform
       FROM bulletin_posts bp
       JOIN note_files nf ON nf.id = bp.note_file_id
       JOIN playthroughs p ON p.id = nf.playthrough_id
       WHERE bp.id = $1`,
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Post not found.' });

    res.json(result.rows[0]);
  } catch {
    res.status(500).json({ message: 'Server error.' });
  }
});

async function runMigrations() {
  await query(`ALTER TABLE game_attachments ADD COLUMN IF NOT EXISTS file_size BIGINT NOT NULL DEFAULT 0`);
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS storage_quota BIGINT NOT NULL DEFAULT 5368709120`);
  await query(`ALTER TABLE games ADD COLUMN IF NOT EXISTS rating NUMERIC(5,2)`);
  await query(`ALTER TABLE games ADD COLUMN IF NOT EXISTS aggregated_rating NUMERIC(5,2)`);
  await query(`ALTER TABLE games ADD COLUMN IF NOT EXISTS remarks TEXT`);
  await query(`ALTER TABLE games ADD COLUMN IF NOT EXISTS wishlist_remarks TEXT`);
  await query(`ALTER TABLE playthroughs ADD COLUMN IF NOT EXISTS rating REAL NOT NULL DEFAULT 2.0`);
  await query(`ALTER TABLE map_pins ADD COLUMN IF NOT EXISTS found BOOLEAN NOT NULL DEFAULT false`);
  await query(`ALTER TABLE game_maps ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await query(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id            SERIAL PRIMARY KEY,
      user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      token_hash    CHAR(64) NOT NULL UNIQUE,
      token_prefix  TEXT NOT NULL,
      scope         TEXT NOT NULL DEFAULT 'read' CHECK (scope IN ('read','write')),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at  TIMESTAMPTZ,
      expires_at    TIMESTAMPTZ
    )`);
  await query(`CREATE INDEX IF NOT EXISTS api_tokens_user_id_idx ON api_tokens(user_id)`);

  // Map pin types (categories): DDL is fatal on error like the rest; backfill and reconcile are not.
  for (const sql of MAP_CATEGORY_DDL) await query(sql);
  for (const sql of MAP_FLOOR_DDL) await query(sql);
  try {
    const r = await withTransaction((client) => backfillMapCategories(client));
    if (!r.skipped) {
      console.log(`map categories backfill: ${r.categories} types, ${r.pinsLinked} pins linked, ${r.entriesSkipped} entries skipped`);
    }
  } catch (err) {
    console.error('map categories backfill failed, will retry on next start:', err.message);
  }
  try {
    const n = await reconcileCategoryStyles({ query });
    if (n) console.log(`map categories: ${n} pins un-linked (colour changed outside a type)`);
  } catch (err) {
    console.error('map categories reconcile failed:', err.message);
  }
}

runMigrations()
  .then(() => app.listen(PORT, () => console.log(`Grimoire backend running on port ${PORT}`)))
  .catch((err) => { console.error('Migration failed:', err); process.exit(1); });
