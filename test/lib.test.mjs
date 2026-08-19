// test/lib.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDateParam, addDays, datesBetween, fmtRange, fmtDayLabel } from '../src/lib/dates.mjs';
import { esc, compact, fmtTime, fmtMoney, niceCeil } from '../src/lib/format.mjs';

test('parseDateParam truncates datetimes to a date', () => {
  assert.equal(parseDateParam('2026-08-05T10:30'), '2026-08-05');
  assert.equal(parseDateParam('2026-08-05'), '2026-08-05');
  assert.equal(parseDateParam(''), null);
  assert.equal(parseDateParam('garbage'), null);
});

test('addDays crosses month boundaries', () => {
  assert.equal(addDays('2026-08-31', 1), '2026-09-01');
  assert.equal(addDays('2026-09-01', -1), '2026-08-31');
});

test('datesBetween is inclusive and capped', () => {
  assert.deepEqual(datesBetween('2026-08-09', '2026-08-11'),
    ['2026-08-09', '2026-08-10', '2026-08-11']);
  assert.equal(datesBetween('2026-01-01', '2026-12-31').length, 92);
});

test('date labels and ranges format for humans', () => {
  assert.equal(fmtDayLabel('2026-08-05'), 'Aug 5');
  assert.equal(fmtRange('2026-08-05', '2026-08-11'), 'Aug 5 – Aug 11, 2026');
});

test('fmtTime rounds 60 minutes up to the next hour', () => {
  assert.equal(fmtTime(3599), '1h 0m');   // 59.98 min must not render "0h 60m"
  assert.equal(fmtTime(25140), '6h 59m');
  assert.equal(fmtTime(0), '0m');
  assert.equal(fmtTime(540), '9m');
});

test('compact and money shorten large values', () => {
  assert.equal(compact(488800000), '488.8M');
  assert.equal(compact(1500), '1.5K');
  assert.equal(compact(89), '89');
  assert.equal(fmtMoney(394.2), '$394');
  assert.equal(fmtMoney(8.559), '$8.56');
});

test('niceCeil picks clean axis ceilings', () => {
  assert.equal(niceCeil(5800), 6000);
  assert.equal(niceCeil(0), 1);
});

test('esc neutralizes HTML metacharacters', () => {
  assert.equal(esc('<script>&"'), '&lt;script&gt;&amp;&quot;');
});
