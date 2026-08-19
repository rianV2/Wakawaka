import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sanitizeId, saveRecord, readRecord, layout, route, params, render, CARD_W }
  from '../src/pages/news.mjs';
import lumina from '../src/themes/lumina.mjs';
import { startServer, fetchText } from './helpers.mjs';

const SAMPLE = JSON.parse(
  readFileSync('test/fixtures/news-sample.json', 'utf8'));

// Records the HTTP tests create land in the real data dir; remove them so a
// test run leaves no trace (and no poison record for the next run to trip on).
const RECORDS = join(process.cwd(), 'data', 'news');
function dropRecord(id) {
  const f = join(RECORDS, `${id}.json`);
  if (existsSync(f)) rmSync(f);
}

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
  } finally { srv.close(); dropRecord('testrec'); }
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

// --- Fix round 1 regressions -------------------------------------------------

test('layout survives a fractional or junk column count', () => {
  // Number('1.5') is 1.5 and new Array(1.5) throws RangeError.
  // Uses four stories so the column count is exercised on its own; with fewer
  // stories than columns the count is capped by the story count (see below).
  const four = [{ h: 1 }, { h: 1 }, { h: 1 }, { h: 1 }];
  for (const [input, want] of [
    ['1.5', 2], ['2.4', 2], ['3.6', 4], ['abc', 2], ['', 2],
    ['-1', 1], ['0', 2], ['99', 4], ['Infinity', 4], ['NaN', 2],
  ]) {
    const l = layout(four, input);
    assert.ok(Number.isInteger(l.cols), `cols must be an integer for ${input}, got ${l.cols}`);
    assert.ok(l.cols >= 1 && l.cols <= 4, `cols out of range for ${input}: ${l.cols}`);
    assert.equal(l.cols, want, `cols for ${JSON.stringify(input)}`);
    assert.equal(l.columns.flat().length, four.length, 'every story survives');
  }
});

test('layout never reserves more columns than there are stories', () => {
  // A lone story on a 2-column sheet would leave an empty column of dead
  // space in the screenshot.
  assert.equal(layout([{ h: 1 }], 2).cols, 1, 'one story uses one column');
  assert.equal(layout([{ h: 1 }], 4).cols, 1, 'an explicit cols cannot exceed the story count');
  assert.equal(layout([{ h: 1 }, { h: 1 }], 4).cols, 2);
  assert.equal(layout([], 2).cols, 1, 'an empty record still has width');
  assert.equal(layout([{ h: 1 }], 2).canvasW, 680, 'canvas narrows to the single column');
});

test('a fractional ?cols renders instead of crashing', async () => {
  const srv = await startServer(8904);
  try {
    saveRecord(RECORDS, 'fracrec', SAMPLE);
    const { status, text } = await fetchText(`${srv.url}/news?id=fracrec&cols=1.5`);
    assert.equal(status, 200, 'fractional cols must not 500');
    assert.ok(text.includes('IHSG Jumps to 6,401'));
  } finally { srv.close(); dropRecord('fracrec'); }
});

test('sanitizeId bounds the length so no oversized path reaches open()', () => {
  const long = sanitizeId('a'.repeat(5000));
  assert.ok(long.length <= 100, `id must be bounded, got ${long.length}`);
});

test('a save failure never leaks a filesystem path into the page', async () => {
  const srv = await startServer(8905);
  const id = 'b'.repeat(5000);
  try {
    const res = await fetch(`${srv.url}/news`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, stories: [] }),
    });
    const text = await res.text();
    assert.ok(!/\/Users\//.test(text), 'absolute path leaked into the rendered page');
    assert.ok(!/ENAMETOOLONG/.test(text), 'raw fs errno leaked into the rendered page');
  } finally { srv.close(); dropRecord(sanitizeId(id)); }
});

test('a non-array stories field renders empty instead of 500ing forever', async () => {
  const srv = await startServer(8906);
  try {
    const posted = await fetch(`${srv.url}/news`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'nstest', title: 'Bad Payload', stories: 'boom' }),
    });
    assert.notEqual(posted.status, 500, 'a malformed payload must not 500');

    // Whatever was persisted must stay renderable — never a permanent 500.
    const replay = await fetchText(`${srv.url}/news?id=nstest`);
    assert.notEqual(replay.status, 500, 'the saved record must not be permanently broken');
  } finally { srv.close(); dropRecord('nstest'); }
});

test('a corrupt record on disk gives a clean message, not a parser error', async () => {
  const srv = await startServer(8907);
  try {
    mkdirSync(RECORDS, { recursive: true });
    writeFileSync(join(RECORDS, 'corrupt.json'), '{"stories":[');
    const { status, text } = await fetchText(`${srv.url}/news?id=corrupt`);
    assert.equal(status, 200);
    assert.ok(!/Unexpected end of JSON|Expected property name/i.test(text),
      'raw JSON parser error surfaced to the page');
    assert.ok(!/\/Users\//.test(text), 'path leaked for a corrupt record');
  } finally { srv.close(); dropRecord('corrupt'); }
});

test('readRecord reports a corrupt file without leaking the parser error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'news-bad-'));
  writeFileSync(join(dir, 'trunc.json'), '{"stories":[');
  assert.throws(() => readRecord(dir, 'trunc'), (e) => {
    assert.ok(!/Unexpected end of JSON|Expected property name/i.test(e.message),
      `raw parser error leaked: ${e.message}`);
    assert.ok(!/\/|\\/.test(e.message), `path leaked: ${e.message}`);
    return true;
  });
});

// --- page sizing -----------------------------------------------------------

const renderNews = (qs, ctx = {}) => render({
  query: new URLSearchParams(qs), body: null,
  ctx: { C: lumina, tz: 'Asia/Jakarta', rootDir: process.cwd(), ...ctx },
});

const pageWidth = (html) => {
  const m = html.match(/\.page \{ width: (\d+)px/);
  assert.ok(m, 'the news sheet must declare its own page width');
  return Number(m[1]);
};

test('the sheet is as wide as the columns it renders', async () => {
  // The scale-to-fit script measures the page, so the declared width is what
  // actually governs the screenshot at every column count. Four stories, so
  // layout()'s "never more columns than stories" cap never masks the sizing.
  const sample = JSON.parse(readFileSync('test/fixtures/news-sample.json', 'utf8'));
  const story = sample.stories[0];
  mkdirSync(RECORDS, { recursive: true });
  writeFileSync(join(RECORDS, 'widths.json'),
    JSON.stringify({ stories: [story, story, story, story] }));
  try {
    const widths = {};
    for (const cols of [1, 2, 3, 4]) {
      widths[cols] = pageWidth(await renderNews(`id=widths&cols=${cols}`));
    }
    for (const cols of [1, 2, 3, 4]) {
      assert.equal(widths[cols], cols * CARD_W + (cols + 1) * 20,
        `?cols=${cols} must size the page for ${cols} column(s)`);
    }
    // The regression: every count used to emit the same 1440px-scaled frame.
    assert.ok(widths[1] < widths[2] && widths[2] < widths[4],
      'more columns must mean a wider sheet, not a rescaled one');
    assert.notEqual(widths[4], widths[1], 'cols=4 must not render at cols=1 width');
  } finally { dropRecord('widths'); }
});

test('the news error page renders a legible card, not a collapsed strip', async () => {
  const html = await renderNews('id=definitely-no-such-record');
  assert.ok(html.includes('class="card error-card"'), 'error path renders the error card');
  assert.ok(html.startsWith('<!doctype html>') && html.trimEnd().endsWith('</html>'));

  // `.error-card { flex: 1 }` only centres inside a page with a real height;
  // the sheet's `height: auto` would collapse it. A later rule must win.
  const heights = [...html.matchAll(/\.page \{[^}]*height: ([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(heights.length, 'the error page must set a page height');
  const final = heights[heights.length - 1];
  assert.notEqual(final, 'auto', 'the error page must not be content-height');
  assert.ok(parseInt(final, 10) >= 300, `error page too short to read as a card: ${final}`);

  // One card wide, not a 2-column sheet with a lone centred message.
  assert.equal(pageWidth(html), CARD_W + 40);
});
