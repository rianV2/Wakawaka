// test/pages.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, findPage } from '../src/pages/index.mjs';
import { startServer } from './helpers.mjs';
import { renderShell } from '../src/lib/shell.mjs';
import lumina from '../src/themes/lumina.mjs';

test('every page module satisfies the contract', () => {
  assert.ok(PAGES.length >= 1);
  for (const p of PAGES) {
    assert.equal(typeof p.route, 'string', 'route must be a string');
    assert.ok(p.route.startsWith('/'), `${p.route} must start with /`);
    assert.equal(typeof p.render, 'function');
    assert.ok(Array.isArray(p.params), `${p.route} must declare params`);
    for (const param of p.params) {
      assert.equal(typeof param.name, 'string');
      assert.equal(typeof param.desc, 'string');
    }
  }
});

test('routes resolve and unknown paths do not', () => {
  assert.equal(findPage('/wakatime').route, '/wakatime');
  assert.equal(findPage('/nope'), undefined);
});

test('every page route is named, so no feature owns bare /', () => {
  for (const p of PAGES) {
    assert.notEqual(p.route, '/', `${p.route} must be a named route`);
    assert.match(p.route, /^\/[a-z][a-z0-9-]*$/, `unexpected route shape: ${p.route}`);
  }
});

test('bare / redirects to the dashboard, preserving the query', async () => {
  const srv = await startServer(8908);
  try {
    const res = await fetch(`${srv.url}/?start=2026-08-05&theme=meridian`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/wakatime?start=2026-08-05&theme=meridian');

    // and following it lands on the real page
    const followed = await fetch(`${srv.url}/?start=2026-08-05&end=2026-08-11`);
    assert.equal(followed.status, 200);
    assert.ok((await followed.text()).includes('Productivity Report'));
  } finally { srv.close(); }
});

test('the dashboard declares its documented params', () => {
  const names = findPage('/wakatime').params.map((p) => p.name);
  for (const expected of ['start', 'end', 'theme']) {
    assert.ok(names.includes(expected), `dashboard must document ?${expected}`);
  }
});

// The baseline byte-comparison only ever renders a successful load, so the
// error branch is structurally outside its reach — it needs its own test.
test('the dashboard renders its error card when the data load fails', async () => {
  const html = await findPage('/wakatime').render({
    query: new URLSearchParams('start=2026-08-05&end=2026-08-11'),
    body: null,
    // No API key and a data dir that cannot exist, so loading must fail.
    ctx: { C: lumina, tz: 'Asia/Jakarta', env: {}, rootDir: '/nonexistent-wakawaka-root' },
  });

  assert.ok(html.includes('class="card error-card"'), 'error path renders the error card');
  // The dashboard's own wording, not the shared kit's generic default.
  assert.ok(html.includes('Couldn\u2019t load WakaTime data'));
  assert.ok(!html.includes('Couldn\u2019t load data'), 'must not fall back to the generic title');
  // A failed load must still produce a whole page, not a bare fragment.
  assert.ok(html.startsWith('<!doctype html>') && html.trimEnd().endsWith('</html>'));
  assert.ok(!html.includes('id="daily-slot"'), 'no chart when there is no data');
});

test('an unfilled css slot leaves no trace in the sheet', () => {
  const NUL = String.fromCharCode(0);
  const shell = (cssSlots) => renderShell({
    C: lumina, title: 'T', cssSlots, body: 'B', footerLeft: 'L', footerRight: 'R',
  });
  // A slot passed as '' must behave exactly like one that was never passed.
  assert.equal(shell({ afterHeader: '' }), shell({}));
  // The empty-slot marker must never survive into the served CSS.
  for (const html of [shell({}), shell({ afterHeader: '' }), shell({ afterHeader: '  .x{}' })]) {
    assert.ok(!html.includes(NUL), 'no sentinel byte may reach the output');
    assert.ok(!html.includes('\n\n\n'), 'no stray blank lines from erased slots');
  }
  assert.ok(shell({ afterHeader: '  .x{}' }).includes('  .x{}'), 'a filled slot still lands');
});

test('the opencode page declares its documented params', () => {
  const page = findPage('/opencode');
  assert.ok(page, '/opencode must be registered');
  const names = page.params.map((p) => p.name);
  for (const expected of ['month', 'theme']) {
    assert.ok(names.includes(expected), `opencode must document ?${expected}`);
  }
});

// The baseline suite deliberately bypasses HTTP (data/ is gitignored, so it
// renders the page directly against a staged fixture) — so nothing else in
// the suite exercises the route's actual server wiring. This does, against
// the real data/opencode/ export that lives in this checkout.
test('GET /opencode is wired up on the real server', async () => {
  const srv = await startServer(8909);
  try {
    const res = await fetch(`${srv.url}/opencode`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    const text = await res.text();
    // Present in both the success and error-card branches, so this holds
    // regardless of what data/opencode/ currently contains.
    assert.ok(text.includes('OpenCode Usage'), 'body must contain the page title');
  } finally { srv.close(); }
});

test('the opencode page renders an error card when no exports exist', async () => {
  const html = await findPage('/opencode').render({
    query: new URLSearchParams(''),
    body: null,
    ctx: { C: lumina, tz: 'Asia/Jakarta', env: {}, rootDir: '/nonexistent-wakawaka-root' },
  });
  assert.ok(html.includes('class="card error-card"'));
  assert.ok(html.includes('Couldn’t load OpenCode usage'));
  assert.ok(!html.includes('Couldn’t load data'), 'must not fall back to the generic title');
  assert.ok(html.startsWith('<!doctype html>') && html.trimEnd().endsWith('</html>'));
});

test('the opencode page rejects an out-of-range month (bad month number) rather than rolling over', async () => {
  const html = await findPage('/opencode').render({
    query: new URLSearchParams('month=9999-99'),
    body: null,
    ctx: { C: lumina, tz: 'Asia/Jakarta', env: {}, rootDir: '/nonexistent-wakawaka-root' },
  });
  assert.ok(!html.includes('March 10007'), 'Date.UTC rollover must not leak into the subtitle');
});

test('the opencode page rejects an out-of-range month (month 00) rather than rolling over', async () => {
  const html = await findPage('/opencode').render({
    query: new URLSearchParams('month=2026-00'),
    body: null,
    ctx: { C: lumina, tz: 'Asia/Jakarta', env: {}, rootDir: '/nonexistent-wakawaka-root' },
  });
  assert.ok(!html.includes('December 2025'), 'Date.UTC rollover must not leak into the subtitle');
});

test('the opencode page still accepts a valid month', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wakawaka-oc-month-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'data', 'opencode'), { recursive: true });
  copyFileSync(
    fileURLToPath(new URL('./fixtures/opencode-baseline.csv', import.meta.url)),
    join(root, 'data', 'opencode', 'usage.csv'));

  const html = await findPage('/opencode').render({
    query: new URLSearchParams('month=2026-08'),
    body: null,
    ctx: { C: lumina, tz: 'Asia/Jakarta', env: {}, rootDir: root },
  });
  assert.ok(html.includes('August 2026'), 'a valid, in-range month must still be accepted');
});
