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

  const page = findPage(url.pathname);
  if (!page) { res.writeHead(404).end('not found'); return; }

  const ctx = {
    C: resolveTheme(url.searchParams.get('theme'), ENV.THEME), // ?theme= overrides THEME in .env
    tz: TZ,
    env: ENV,
    rootDir: ROOT,
  };

  try {
    const html = await page.render({ query: url.searchParams, body: null, ctx });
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
