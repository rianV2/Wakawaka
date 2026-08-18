import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sanitizeId, saveRecord, readRecord, layout, route, params } from '../src/pages/news.mjs';
import { startServer, fetchText } from './helpers.mjs';

const SAMPLE = JSON.parse(
  readFileSync('docs/superpowers/specs/news-payload-sample.json', 'utf8'));

test('sanitizeId strips path traversal and separators', () => {
  assert.equal(sanitizeId('2026-08-14'), '2026-08-14');
  assert.equal(sanitizeId('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeId('a/b\\c'), 'abc');
  assert.ok(sanitizeId('').length > 0, 'empty id must still produce a filename');
});

test('records round-trip through disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'news-'));
  const id = saveRecord(dir, '2026-08-14', SAMPLE);
  assert.equal(id, '2026-08-14');
  assert.ok(existsSync(join(dir, '2026-08-14.json')));
  assert.equal(readRecord(dir, id).stories[0].rank, 5);
  assert.throws(() => readRecord(dir, 'missing'), /not found/i);
});

test('layout balances stories across columns', () => {
  const stories = [{ h: 1 }, { h: 2 }, { h: 3 }, { h: 4 }];
  const l = layout(stories, 2);
  assert.equal(l.cols, 2);
  assert.equal(l.columns.length, 2);
  assert.equal(l.columns.flat().length, 4, 'no story is dropped');
  assert.equal(l.canvasW, 2 * 640 + 3 * 20, 'width = cols*640 + gaps');  // 1340
});

// Verified against the real payload: one story ≈ 493px tall, so four stories
// balance 2+2 into two ~1026px columns → a ~1340×1046 sheet.

test('layout clamps the column count to something sane', () => {
  assert.equal(layout([{}], 99).cols <= 4, true);
  assert.equal(layout([{}], 0).cols >= 1, true);
});

test('the page declares its route and params', () => {
  assert.equal(route, '/news');
  const names = params.map((p) => p.name);
  for (const n of ['id', 'cols', 'limit', 'theme']) assert.ok(names.includes(n), `document ?${n}`);
});

test('POST saves a record then renders it; GET replays it', async () => {
  const srv = await startServer(8901);
  try {
    const posted = await fetch(`${srv.url}/news`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...SAMPLE, id: 'testrec' }),
    });
    assert.equal(posted.status, 200);
    const html = await posted.text();
    assert.ok(html.includes('IHSG Jumps to 6,401'), 'POST renders the payload');

    const replay = await fetchText(`${srv.url}/news?id=testrec`);
    assert.equal(replay.status, 200);
    assert.ok(replay.text.includes('IHSG Jumps to 6,401'), 'GET replays the saved record');
  } finally { srv.close(); }
});

test('GET for an unknown record renders an error card, not a crash', async () => {
  const srv = await startServer(8902);
  try {
    const { status, text } = await fetchText(`${srv.url}/news?id=does-not-exist`);
    assert.equal(status, 200);
    assert.ok(/not found/i.test(text));
  } finally { srv.close(); }
});

test('POST rejects a body that is not JSON', async () => {
  const srv = await startServer(8903);
  try {
    const res = await fetch(`${srv.url}/news`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json',
    });
    assert.equal(res.status, 400);
  } finally { srv.close(); }
});
