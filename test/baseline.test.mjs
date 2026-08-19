// test/baseline.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer, fetchText } from './helpers.mjs';

// Tracked fixtures, so `git clone && make test` is the whole setup. Resolved
// relative to this file rather than cwd, so the suite runs from anywhere.
const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));

for (const theme of ['lumina', 'meridian']) {
  test(`dashboard renders identically to baseline (${theme})`, async () => {
    const expected = readFileSync(`${FIXTURES}dashboard-${theme}.html`, 'utf8');
    const srv = await startServer();
    try {
      const { status, text } = await fetchText(
        `${srv.url}/wakatime?start=2026-08-05&end=2026-08-11&theme=${theme}`);
      assert.equal(status, 200);
      // The generated-at timestamp is the only legitimate difference.
      const strip = (s) => s.replace(/generated [^<]*/g, 'generated TIMESTAMP');
      assert.equal(strip(text), strip(expected));
    } finally { srv.close(); }
  });
}

import { mkdtempSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findPage } from '../src/pages/index.mjs';
import lumina from '../src/themes/lumina.mjs';
import meridian from '../src/themes/meridian.mjs';

// data/ is gitignored, so the OpenCode baseline renders the page directly with
// a committed fixture staged into a temp rootDir, rather than over HTTP.
// Registers its own cleanup against the test context, matching the
// mkdtempSync/t.after(rmSync) convention in test/opencode.test.mjs.
function stagedRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'wakawaka-oc-baseline-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'data', 'opencode'), { recursive: true });
  copyFileSync(`${FIXTURES}opencode-baseline.csv`, join(root, 'data', 'opencode', 'usage.csv'));
  return root;
}

for (const [name, C] of [['lumina', lumina], ['meridian', meridian]]) {
  test(`opencode report renders identically to baseline (${name})`, async (t) => {
    const expected = readFileSync(`${FIXTURES}opencode-${name}.html`, 'utf8');
    const html = await findPage('/opencode').render({
      query: new URLSearchParams('month=2026-08'),
      body: null,
      ctx: { C, tz: 'Asia/Jakarta', env: {}, rootDir: stagedRoot(t) },
    });
    const strip = (s) => s.replace(/generated [^<]*/g, 'generated TIMESTAMP');
    assert.equal(strip(html), strip(expected));
  });
}
