import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  isBlockedAddress, hostAllowed, sniffImage, createSafeFetch, safeFetch, SafeFetchError,
} from '../src/safeFetch.js';

// Minimal valid PNG header (1x1): signature + IHDR chunk start.
const PNG_1x1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'
);

describe('isBlockedAddress', () => {
  const blocked = [
    '127.0.0.1', '::1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '100.100.100.100', '::ffff:10.0.0.1', '::ffff:a00:1', 'fc00::1', 'fe80::1',
    '0.0.0.0', '::', '192.0.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::127.0.0.1', '64:ff9b::a00:1', '2002:a00:1::1', 'not-an-ip',
  ];
  const allowed = ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', '172.32.0.1', '100.128.0.1'];
  for (const ip of blocked) test(`blocks ${ip}`, () => assert.equal(isBlockedAddress(ip), true));
  for (const ip of allowed) test(`allows ${ip}`, () => assert.equal(isBlockedAddress(ip), false));
});

describe('hostAllowed', () => {
  test('wildcard allows any', () => assert.equal(hostAllowed('anything.com', '*'), true));
  test('exact match', () => {
    assert.equal(hostAllowed('api.igdb.com', ['api.igdb.com']), true);
    assert.equal(hostAllowed('x.api.igdb.com', ['api.igdb.com']), false);
  });
  test('suffix match', () => {
    assert.equal(hostAllowed('img.example.com', ['.example.com']), true);
    assert.equal(hostAllowed('example.com', ['.example.com']), true);
    assert.equal(hostAllowed('evil-example.com', ['.example.com']), false);
    assert.equal(hostAllowed('example.com.evil.net', ['.example.com']), false);
  });
});

describe('URL validation (real safeFetch, no network reached)', () => {
  const rejects = async (url, msg) => {
    await assert.rejects(safeFetch(url), (err) => err instanceof SafeFetchError && err.message === msg);
  };
  test('rejects non-http schemes', async () => {
    await rejects('file:///etc/passwd', 'Scheme not allowed');
    await rejects('ftp://example.com/a.png', 'Scheme not allowed');
    await rejects('gopher://example.com/', 'Scheme not allowed');
  });
  test('rejects userinfo', () => rejects('http://user:pass@example.com/a.png', 'Credentials in URL not allowed'));
  test('rejects non-default port', async () => {
    await rejects('http://example.com:8080/a.png', 'Port not allowed');
    await rejects('https://example.com:5432/', 'Port not allowed');
  });
  test('rejects blocked literal IPs', async () => {
    await rejects('http://127.0.0.1/a.png', 'Host not allowed');
    await rejects('http://169.254.169.254/latest/meta-data/', 'Host not allowed');
    await rejects('http://[::1]/a.png', 'Host not allowed');
    await rejects('http://[::ffff:a00:1]/a.png', 'Host not allowed');
    await rejects('http://0x7f000001/a.png', 'Host not allowed'); // WHATWG URL normalises to 127.0.0.1
  });
  test('rejects allowHosts mismatch', async () => {
    await assert.rejects(
      safeFetch('https://evil-example.com/a.png', { allowHosts: ['.example.com'] }),
      { message: 'Host not allowed' }
    );
  });
});

describe('sniffImage', () => {
  test('png', () => assert.deepEqual(sniffImage(PNG_1x1), { mime: 'image/png', width: 1, height: 1 }));
  test('gif', () => {
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([2, 0, 3, 0])]);
    assert.deepEqual(sniffImage(gif), { mime: 'image/gif', width: 2, height: 3 });
  });
  test('svg / html rejected', () => {
    assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>')), null);
    assert.equal(sniffImage(Buffer.from('<html></html>')), null);
  });
});

// Local server tests. The resolver and IP check are stubbed EXPLICITLY via
// createSafeFetch(); the exported `safeFetch` used by the route is unaffected.
describe('fetch behaviour against a local server (stubbed deps)', () => {
  let server;
  let port;
  const hosts = { 'ok.test': '127.0.0.1', 'blocked.test': '10.0.0.1' };
  const testFetch = createSafeFetch({
    resolve: async (host) => {
      if (!hosts[host]) throw new Error('ENOTFOUND');
      return [{ address: hosts[host], family: 4 }];
    },
    // Treat loopback as public for this test only; everything else uses the real check.
    isBlocked: (ip) => (ip === '127.0.0.1' ? false : isBlockedAddress(ip)),
    allowNonDefaultPorts: true,
  });

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/img') { res.setHeader('content-type', 'image/png'); return res.end(PNG_1x1); }
      if (req.url === '/svg') { res.setHeader('content-type', 'image/svg+xml'); return res.end('<svg/>'); }
      if (req.url === '/text-as-png') { res.setHeader('content-type', 'image/png'); return res.end('hello'); }
      if (req.url === '/big') {
        // No content-length: chunked stream, must be cut by the byte counter.
        res.write(Buffer.alloc(4096));
        res.write(Buffer.alloc(4096));
        return res.end(Buffer.alloc(4096));
      }
      if (req.url === '/big-declared') {
        res.setHeader('content-length', '100000');
        return res.end(Buffer.alloc(100000));
      }
      if (req.url === '/slow') return; // never responds
      if (req.url === '/redir-ok') { res.writeHead(302, { location: '/img' }); return res.end(); }
      if (req.url === '/redir-blocked') {
        res.writeHead(302, { location: `http://blocked.test:${port}/img` });
        return res.end();
      }
      if (req.url === '/redir-loop') { res.writeHead(302, { location: '/redir-loop' }); return res.end(); }
      if (req.url === '/redir-file') { res.writeHead(302, { location: 'file:///etc/passwd' }); return res.end(); }
      res.statusCode = 404;
      res.end('secret body');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  });
  after(() => { server.closeAllConnections?.(); server.close(); });

  const url = (p, host = 'ok.test') => `http://${host}:${port}${p}`;

  test('fetches a png (connection pinned to resolved IP)', async () => {
    const r = await testFetch(url('/img'));
    assert.equal(r.contentType, 'image/png');
    assert.deepEqual(r.buffer, PNG_1x1);
  });
  test('host resolving to blocked IP rejected', async () => {
    await assert.rejects(testFetch(url('/img', 'blocked.test')), { message: 'Host not allowed' });
  });
  test('svg rejected', async () => {
    await assert.rejects(testFetch(url('/svg')), { message: 'Not an image' });
  });
  test('content-type is not trusted', async () => {
    await assert.rejects(testFetch(url('/text-as-png')), { message: 'Not an image' });
  });
  test('non-2xx does not echo body', async () => {
    await assert.rejects(testFetch(url('/nope')), (err) => {
      assert.equal(err.message, 'Could not fetch URL (404)');
      return true;
    });
  });
  test('byte cap on streamed body', async () => {
    await assert.rejects(testFetch(url('/big'), { maxBytes: 5000 }), { message: 'Too large' });
  });
  test('byte cap on declared content-length', async () => {
    await assert.rejects(testFetch(url('/big-declared'), { maxBytes: 5000 }), { message: 'Too large' });
  });
  test('timeout', async () => {
    await assert.rejects(testFetch(url('/slow'), { timeoutMs: 200 }), { message: 'Timed out' });
  });
  test('follows a safe redirect', async () => {
    const r = await testFetch(url('/redir-ok'));
    assert.equal(r.contentType, 'image/png');
  });
  test('redirect to blocked host rejected', async () => {
    await assert.rejects(testFetch(url('/redir-blocked')), { message: 'Host not allowed' });
  });
  test('redirect to other scheme rejected', async () => {
    await assert.rejects(testFetch(url('/redir-file')), { message: 'Scheme not allowed' });
  });
  test('redirect limit', async () => {
    await assert.rejects(testFetch(url('/redir-loop')), { message: 'Too many redirects' });
  });
});
