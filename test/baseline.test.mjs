// test/baseline.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { startServer, fetchText } from './helpers.mjs';

const BASE = '/tmp/wakawaka-baseline';

for (const theme of ['lumina', 'meridian']) {
  test(`dashboard renders identically to baseline (${theme})`, async () => {
    const file = `${BASE}/${theme}.html`;
    if (!existsSync(file)) {
      assert.fail(`missing baseline ${file} — run Task 1 Step 1 first`);
    }
    const expected = readFileSync(file, 'utf8');
    const srv = await startServer();
    try {
      const { status, text } = await fetchText(
        `${srv.url}/?start=2026-08-05&end=2026-08-11&theme=${theme}`);
      assert.equal(status, 200);
      // The generated-at timestamp is the only legitimate difference.
      const strip = (s) => s.replace(/generated [^<]*/g, 'generated TIMESTAMP');
      assert.equal(strip(text), strip(expected));
    } finally { srv.close(); }
  });
}
