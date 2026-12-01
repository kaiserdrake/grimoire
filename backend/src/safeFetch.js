// SSRF-safe outbound fetch for user-supplied URLs.
//
// - http/https only, no userinfo, default ports only.
// - Every resolved address must be public; the connection is pinned to the
//   validated address (custom Agent lookup) so a DNS rebind can't slip through.
// - Manual redirects, each hop re-validated.
// - Timeout, streamed byte cap, and image magic-byte sniffing (no SVG).
//
// Uses node's http/https directly (no new dependency) so the pinned lookup is
// fully under our control.

import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';

export class SafeFetchError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

// ── IP classification ─────────────────────────────────────────────────────────

function ipv4ToInt(ip) {
  const p = ip.split('.').map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

const V4_BLOCKED = [
  ['0.0.0.0', 8],        // "this" network
  ['10.0.0.0', 8],       // private
  ['100.64.0.0', 10],    // CGNAT / Tailscale
  ['127.0.0.0', 8],      // loopback
  ['169.254.0.0', 16],   // link-local / cloud metadata
  ['172.16.0.0', 12],    // private
  ['192.0.0.0', 24],     // IETF protocol assignments
  ['192.0.2.0', 24],     // TEST-NET-1
  ['192.168.0.0', 16],   // private
  ['198.18.0.0', 15],    // benchmarking
  ['198.51.100.0', 24],  // TEST-NET-2
  ['203.0.113.0', 24],   // TEST-NET-3
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved + broadcast
].map(([base, bits]) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { net: (ipv4ToInt(base) & mask) >>> 0, mask };
});

function isBlockedIPv4(ip) {
  const n = ipv4ToInt(ip);
  return V4_BLOCKED.some(({ net: base, mask }) => ((n & mask) >>> 0) === base);
}

// Expand an IPv6 string into 8 16-bit groups. Handles "::" and a trailing dotted v4.
function ipv6Groups(ip) {
  let s = ip.split('%')[0].toLowerCase();
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const n = ipv4ToInt(tail);
    s = `${s.slice(0, lastColon + 1)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, rest] = s.split('::');
  const h = head ? head.split(':') : [];
  const r = rest !== undefined ? (rest ? rest.split(':') : []) : null;
  const groups = r === null ? h : [...h, ...Array(8 - h.length - r.length).fill('0'), ...r];
  return groups.map((g) => parseInt(g, 16));
}

function isBlockedIPv6(ip) {
  const g = ipv6Groups(ip);
  if (g.length !== 8 || g.some((x) => Number.isNaN(x))) return true;
  const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;

  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compat): judge the embedded v4.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    if (g[5] === 0 && g[6] === 0 && g[7] <= 1) return true; // :: and ::1
    return isBlockedIPv4(embeddedV4());
  }
  // Only global unicast 2000::/3 is reachable on the public internet.
  if ((g[0] & 0xe000) !== 0x2000) return true; // covers fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x2001 && g[1] === 0x0000) return true; // Teredo
  if (g[0] === 0x2002) {
    // 6to4: embedded v4 in groups 1-2
    return isBlockedIPv4(`${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`);
  }
  return false;
}

/** True when the address must not be contacted (non-public or unparseable). */
export function isBlockedAddress(ip) {
  const v = net.isIP(String(ip).split('%')[0]);
  if (v === 4) return isBlockedIPv4(ip);
  if (v === 6) return isBlockedIPv6(ip);
  return true;
}

/** Exact host match, or ".suffix" matching the suffix's subdomains and the bare domain. */
export function hostAllowed(host, allowHosts) {
  if (allowHosts === undefined || allowHosts === '*') return true;
  const h = host.toLowerCase().replace(/\.$/, '');
  return allowHosts.some((entry) => {
    const e = entry.toLowerCase();
    if (e.startsWith('.')) return h.endsWith(e) || h === e.slice(1);
    return h === e;
  });
}

// ── Image sniffing ────────────────────────────────────────────────────────────

const MAX_DIMENSION = 16384;

/** Returns { mime, width, height } for png/jpeg/gif/webp, or null. */
export function sniffImage(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a
      && buf.toString('ascii', 12, 16) === 'IHDR') {
    return { mime: 'image/png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 10 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
    return { mime: 'image/gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { mime: 'image/webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L' && buf[20] === 0x2f) {
      const b = buf.readUInt32LE(21);
      return { mime: 'image/webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') {
      return { mime: 'image/webp', width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    }
    return null;
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      // SOF0-15 except DHT (c4), JPG (c8), DAC (cc)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: 'image/jpeg', width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      if (len < 2) return null;
      i += 2 + len;
    }
    return null;
  }
  return null;
}

// ── Fetch ─────────────────────────────────────────────────────────────────────

async function dnsResolveAll(host) {
  const addrs = await dns.promises.lookup(host, { all: true, verbatim: true });
  return addrs.map((a) => ({ address: a.address, family: a.family }));
}

/**
 * Build a safeFetch bound to the given dependencies. Production code uses the
 * default export `safeFetch`; tests build their own instance with stubbed
 * resolver/IP check. Nothing reachable from a request can change these deps.
 */
export function createSafeFetch({
  resolve = dnsResolveAll,
  isBlocked = isBlockedAddress,
  allowNonDefaultPorts = false,
} = {}) {
  async function validate(rawUrl, allowHosts) {
    let u;
    try { u = new URL(rawUrl); } catch { throw new SafeFetchError('Invalid URL'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SafeFetchError('Scheme not allowed');
    if (u.username || u.password) throw new SafeFetchError('Credentials in URL not allowed');
    if (u.port !== '' && !allowNonDefaultPorts) throw new SafeFetchError('Port not allowed');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!host || !hostAllowed(host, allowHosts)) throw new SafeFetchError('Host not allowed');

    let addrs;
    if (net.isIP(host)) {
      addrs = [{ address: host, family: net.isIP(host) }];
    } else {
      try { addrs = await resolve(host); } catch { throw new SafeFetchError('Host not found'); }
    }
    if (!addrs.length || addrs.some((a) => isBlocked(a.address))) throw new SafeFetchError('Host not allowed');
    return { u, host, pinned: addrs[0] };
  }

  function request(u, host, pinned, signal, maxBytes) {
    const mod = u.protocol === 'https:' ? https : http;
    const lookup = (_hostname, opts, cb) => {
      if (typeof opts === 'function') cb = opts;
      if (opts && opts.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
      else cb(null, pinned.address, pinned.family);
    };
    const agent = new mod.Agent({ lookup, keepAlive: false });

    return new Promise((resolve, reject) => {
      const req = mod.request(u, {
        method: 'GET',
        agent,
        signal,
        servername: net.isIP(host) ? undefined : host, // SNI = original name
        headers: { 'user-agent': 'grimoire', accept: '*/*' },
      }, (res) => {
        const status = res.statusCode;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ status, location: res.headers.location, headers: res.headers });
        }
        const declared = Number(res.headers['content-length']);
        if (Number.isFinite(declared) && declared > maxBytes) {
          req.destroy();
          return reject(new SafeFetchError('Too large'));
        }
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > maxBytes) {
            req.destroy();
            reject(new SafeFetchError('Too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
        // Aborted mid-body without an 'error' event: settle anyway (no-op if already settled).
        res.on('close', () => { if (!res.complete) reject(new Error('aborted')); });
      });
      req.on('error', reject);
      req.end();
    }).finally(() => agent.destroy());
  }

  return async function safeFetch(url, {
    allowHosts = '*',
    maxBytes = 50 * 1024 * 1024,
    timeoutMs = 15000,
    accept = 'image',
    maxRedirects = 3,
  } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let current = String(url);
      for (let hop = 0; ; hop++) {
        const { u, host, pinned } = await validate(current, allowHosts);
        let res;
        try {
          res = await request(u, host, pinned, controller.signal, maxBytes);
        } catch (err) {
          if (err instanceof SafeFetchError) throw err;
          if (controller.signal.aborted) throw new SafeFetchError('Timed out');
          throw new SafeFetchError('Could not fetch URL');
        }
        if (res.location) {
          if (hop >= maxRedirects) throw new SafeFetchError('Too many redirects');
          current = new URL(res.location, u).toString();
          continue;
        }
        if (res.status < 200 || res.status >= 300) throw new SafeFetchError(`Could not fetch URL (${res.status})`);

        if (accept === 'json') {
          try {
            return { data: JSON.parse(res.body.toString('utf8')), finalUrl: current };
          } catch {
            throw new SafeFetchError('Not JSON');
          }
        }
        const img = sniffImage(res.body);
        if (!img) throw new SafeFetchError('Not an image');
        if (!img.width || !img.height || img.width > MAX_DIMENSION || img.height > MAX_DIMENSION) {
          throw new SafeFetchError('Image dimensions not allowed');
        }
        return { buffer: res.body, contentType: img.mime, width: img.width, height: img.height, finalUrl: current };
      }
    } finally {
      clearTimeout(timer);
    }
  };
}

export const safeFetch = createSafeFetch();
