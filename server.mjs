// Wakawaka — report server.
// Routes are page modules under src/pages/; this file only dispatches.
//
//   node server.mjs
//   open http://localhost:8787/?start=2026-08-05&end=2026-08-11
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './src/lib/env.mjs';
import { resolveTheme } from './src/themes/index.mjs';
import { PAGES, findPage } from './src/pages/index.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const TZ = 'Asia/Jakarta';
const ENV = loadEnv(join(ROOT, '.env'));

const MAX_BODY = 256 * 1024; // 256KB cap — these are text payloads

// Reads the request body, aborting the upload the moment it exceeds the cap
// rather than buffering it all and checking the size afterwards.
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    const chunks = [];
    const settle = (fn, v) => { if (!done) { done = true; fn(v); } };
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        // Stop consuming immediately and drop what was buffered — the caller
        // destroys the request once its 413 has been written.
        chunks.length = 0;
        req.pause();
        settle(reject, new Error('payload too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => settle(resolve, Buffer.concat(chunks).toString('utf8')));
    req.on('error', (e) => settle(reject, e));
  });
}

// Plain-text route index, built from what each page declares.
function routesDoc() {
  return PAGES.map((p) => {
    const params = p.params.map((q) => `    ?${q.name}=${q.example ?? '…'}  ${q.desc}`).join('\n');
    return `${p.route}\n${params}`;
  }).join('\n\n') + '\n';
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/routes') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(routesDoc());
    return;
  }

  // Every feature has a named route; bare / is kept as a convenience redirect
  // to the dashboard so existing bookmarks and hermes URLs keep working.
  if (url.pathname === '/') {
    res.writeHead(302, { location: '/wakatime' + url.search });
    res.end();
    return;
  }

  const page = findPage(url.pathname);
  if (!page) { res.writeHead(404).end('not found'); return; }

  const ctx = {
    C: resolveTheme(url.searchParams.get('theme'), ENV.THEME), // ?theme= overrides THEME in .env
    tz: TZ,
    env: ENV,
    rootDir: ROOT,
  };

  // POST carries a JSON payload the page records before rendering it.
  let body = null;
  if (req.method === 'POST') {
    let raw;
    try {
      raw = await readBody(req);
    } catch (e) {
      // The upload was already cut off; answer, then drop the half-sent request
      // so the client reads a real 413 instead of a bare socket reset.
      res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(e.message, () => req.destroy());
      return;
    }
    try {
      body = JSON.parse(raw);
    } catch {
      body = undefined;
    }
    // A page reads fields off the body, so only a JSON object is usable —
    // `null`, a bare string, or an array is as unusable as malformed JSON.
    if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('body must be a JSON object');
      return;
    }
  }

  try {
    const html = await page.render({ query: url.searchParams, body, ctx });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`render failed: ${e.message}`);
  }
});

// Localhost only — this server renders private data and accepts writes.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Wakawaka → http://localhost:${PORT}/  (routes: /routes)`);
});
