// test/opencode.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
