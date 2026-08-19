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
