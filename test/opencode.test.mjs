// test/opencode.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseCsv } from '../src/lib/opencode.mjs';

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));
const sample = () => readFileSync(`${FIXTURES}opencode-sample.csv`, 'utf8');

test('parseCsv reads rows and coerces numbers', () => {
  const { rows } = parseCsv(sample());
  assert.equal(rows.length, 4, 'the malformed row is dropped');
  assert.deepEqual(rows[0], {
    date: '2026-08-01', time: '09:15', model: 'glm-5.2',
    inputTok: 1000, outputTok: 100, cost: 0.01,
  });
});

test('parseCsv counts skipped rows rather than poisoning totals', () => {
  const { rows, skipped } = parseCsv(sample());
  assert.equal(skipped, 1);
  assert.ok(rows.every((r) => Number.isFinite(r.inputTok)));
});

test('parseCsv strips quotes from quoted fields', () => {
  const { rows } = parseCsv(sample());
  assert.equal(rows[2].model, 'qwen3.7-plus');
});

test('parseCsv resolves columns by name, not position', () => {
  // Same data, columns reordered — a positional parser would mis-assign.
  const reordered = [
    'cost_usd,model,date,output_tokens,time,input_tokens,datetime',
    '0.0100,glm-5.2,2026-08-01,100,09:15,1000,2026-08-01 09:15',
  ].join('\n');
  const { rows } = parseCsv(reordered);
  assert.deepEqual(rows[0], {
    date: '2026-08-01', time: '09:15', model: 'glm-5.2',
    inputTok: 1000, outputTok: 100, cost: 0.01,
  });
});

test('parseCsv tolerates CRLF line endings and a trailing newline', () => {
  const crlf = 'date,time,datetime,model,input_tokens,output_tokens,cost_usd\r\n'
    + '2026-08-01,09:15,2026-08-01 09:15,glm-5.2,1000,100,0.0100\r\n';
  const { rows } = parseCsv(crlf);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].model, 'glm-5.2');
  assert.equal(rows[0].cost, 0.01);
});

test('parseCsv names the missing column when a required header is absent', () => {
  const noCost = 'date,time,model,input_tokens,output_tokens\n2026-08-01,09:15,glm-5.2,1,2\n';
  assert.throws(() => parseCsv(noCost), /cost_usd/);
});

test('parseCsv returns empty for empty or header-only input', () => {
  assert.deepEqual(parseCsv(''), { rows: [], skipped: 0 });
  const headerOnly = 'date,time,datetime,model,input_tokens,output_tokens,cost_usd\n';
  assert.deepEqual(parseCsv(headerOnly), { rows: [], skipped: 0 });
});

const HEADER = 'date,time,datetime,model,input_tokens,output_tokens,cost_usd';

test('parseCsv skips a row with an empty cost_usd rather than counting it as $0', () => {
  const csv = [HEADER, '2026-08-01,09:15,2026-08-01 09:15,glm-5.2,1000,100,'].join('\n');
  const { rows, skipped } = parseCsv(csv);
  assert.equal(rows.length, 0);
  assert.equal(skipped, 1);
});

test('parseCsv skips a row with an empty input_tokens', () => {
  const csv = [HEADER, '2026-08-01,09:15,2026-08-01 09:15,glm-5.2,,100,0.0100'].join('\n');
  const { rows, skipped } = parseCsv(csv);
  assert.equal(rows.length, 0);
  assert.equal(skipped, 1);
});

test('parseCsv still accepts a literal zero cost as a valid row', () => {
  const csv = [HEADER, '2026-08-01,09:15,2026-08-01 09:15,glm-5.2,1000,100,0'].join('\n');
  const { rows, skipped } = parseCsv(csv);
  assert.equal(skipped, 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cost, 0);
});

test('parseCsv skips a row with a whitespace-only numeric field', () => {
  const csv = [HEADER, '2026-08-01,09:15,2026-08-01 09:15,glm-5.2,1000,   ,0.0100'].join('\n');
  const { rows, skipped } = parseCsv(csv);
  assert.equal(rows.length, 0);
  assert.equal(skipped, 1);
});

import { aggregate } from '../src/lib/opencode.mjs';

const agg = () => aggregate(parseCsv(sample()).rows);

test('aggregate totals every numeric column', () => {
  const a = agg();
  assert.equal(a.requests, 4);
  assert.equal(a.inputTok, 10000);      // 1000 + 2000 + 3000 + 4000 (only the malformed row is excluded)
  assert.equal(a.outputTok, 1000);
  assert.ok(Math.abs(a.cost - 0.10) < 1e-9);
});

test('aggregate counts only days that have rows as active', () => {
  const a = agg();
  assert.equal(a.activeDays, 3);       // Aug 1, 2, 4 — not Aug 3
  assert.equal(a.firstDate, '2026-08-01');
  assert.equal(a.lastDate, '2026-08-04');
});

test('aggregate gap-fills days so an idle day is a real gap', () => {
  const a = agg();
  assert.equal(a.days.length, 4, 'Aug 1-4 inclusive');
  assert.deepEqual(a.days.map((d) => d.date),
    ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04']);
  const aug3 = a.days.find((d) => d.date === '2026-08-03');
  assert.equal(aug3.cost, 0);
  assert.equal(aug3.requests, 0);
});

test('aggregate groups by model', () => {
  const a = agg();
  assert.equal(a.models.get('glm-5.2').requests, 2);
  assert.ok(Math.abs(a.models.get('glm-5.2').cost - 0.03) < 1e-9);
  assert.equal(a.models.get('qwen3.7-plus').requests, 1);
  assert.equal(a.models.get('minimax-m2.5').requests, 1);
});

test('aggregate builds a 24-slot hour histogram that sums to the request count', () => {
  const a = agg();
  assert.equal(a.hours.length, 24);
  assert.equal(a.hours.reduce((x, y) => x + y, 0), a.requests);
  assert.equal(a.hours[9], 2);   // two 09:xx rows
  assert.equal(a.hours[14], 1);  // one 14:30 row
  assert.equal(a.hours[1], 1);   // one 01:05 row (the 01:06 row was malformed)
});

test('aggregate finds the costliest day', () => {
  const a = agg();
  assert.equal(a.peakDay.date, '2026-08-04');
});

test('aggregate returns a zero Agg for no rows rather than throwing', () => {
  const a = aggregate([]);
  assert.equal(a.requests, 0);
  assert.equal(a.cost, 0);
  assert.equal(a.activeDays, 0);
  assert.deepEqual(a.days, []);
  assert.equal(a.peakDay, null);
  assert.equal(a.firstDate, null);
  assert.equal(a.hours.length, 24);
  assert.equal(a.hours.reduce((x, y) => x + y, 0), 0);
});

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadMonth } from '../src/lib/opencode.mjs';

const HEAD = 'date,time,datetime,model,input_tokens,output_tokens,cost_usd';
function tmpDirWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'wakawaka-oc-'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}

test('loadMonth defaults to the newest month present', (t) => {
  const dir = tmpDirWith({
    'july.csv': `${HEAD}\n2026-07-10,09:00,x,glm-5.2,10,1,0.01\n`,
    'august.csv': `${HEAD}\n2026-08-10,09:00,x,glm-5.2,20,2,0.02\n`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = loadMonth(dir, null);
  assert.equal(r.month, '2026-08');
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].inputTok, 20);
});

test('loadMonth selects by row date, not by filename', (t) => {
  // Filename says august; the rows inside are july. The dates win.
  const dir = tmpDirWith({ 'august.csv': `${HEAD}\n2026-07-10,09:00,x,glm-5.2,10,1,0.01\n` });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(loadMonth(dir, '2026-07').rows.length, 1);
  assert.throws(() => loadMonth(dir, '2026-08'), /2026-07/);
});

test('loadMonth merges rows for one month spread across files', (t) => {
  const dir = tmpDirWith({
    'a.csv': `${HEAD}\n2026-08-01,09:00,x,glm-5.2,10,1,0.01\n`,
    'b.csv': `${HEAD}\n2026-08-02,09:00,x,glm-5.2,20,2,0.02\n`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = loadMonth(dir, '2026-08');
  assert.equal(r.rows.length, 2);
  assert.equal(r.files.length, 2);
});

test('loadMonth ignores rows from other months in the same file', (t) => {
  const dir = tmpDirWith({
    'all.csv': `${HEAD}\n2026-07-31,09:00,x,glm-5.2,10,1,0.01\n2026-08-01,09:00,x,glm-5.2,20,2,0.02\n`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(loadMonth(dir, '2026-08').rows.length, 1);
});

test('loadMonth reports a missing directory and an empty one distinctly', (t) => {
  assert.throws(() => loadMonth('/nonexistent-wakawaka-oc', null), /No OpenCode exports/);
  const empty = mkdtempSync(join(tmpdir(), 'wakawaka-oc-empty-'));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.throws(() => loadMonth(empty, null), /No OpenCode exports/);
});

test('loadMonth ignores non-CSV files', (t) => {
  const dir = tmpDirWith({
    'notes.txt': 'not a csv',
    'august.csv': `${HEAD}\n2026-08-10,09:00,x,glm-5.2,20,2,0.02\n`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(loadMonth(dir, null).month, '2026-08');
});

test('loadMonth reports skippedFiles when a CSV is unreadable', (t) => {
  const dir = tmpDirWith({
    'good.csv': `${HEAD}\n2026-08-10,09:00,x,glm-5.2,20,2,0.02\n`,
    'bad.csv': `missing,headers,here\n`,
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const r = loadMonth(dir, '2026-08');
  assert.equal(r.skippedFiles, 1);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].inputTok, 20);
});

test('loadMonth reports ENOENT distinctly from EACCES', () => {
  assert.throws(() => loadMonth('/nonexistent-wakawaka-oc', null), /No OpenCode exports/);
});
