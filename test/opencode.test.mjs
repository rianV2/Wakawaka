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
