// test/charts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyCostSvg } from '../src/lib/charts.mjs';
import lumina from '../src/themes/lumina.mjs';
import meridian from '../src/themes/meridian.mjs';

const days = [
  { date: '2026-08-01', cost: 0.83, requests: 72 },
  { date: '2026-08-02', cost: 2.83, requests: 150 },
  { date: '2026-08-03', cost: 0, requests: 0 },
  { date: '2026-08-04', cost: 13.29, requests: 505 },
];

test('dailyCostSvg renders a sized svg', () => {
  const svg = dailyCostSvg(lumina, days, 800, 300);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.trimEnd().endsWith('</svg>'));
  assert.ok(svg.includes('width="800"'));
  assert.ok(svg.includes('height="300"'));
});

test('dailyCostSvg draws one bar per day with data and none for an idle day', () => {
  const svg = dailyCostSvg(lumina, days, 800, 300);
  // Three days have cost; the zero-cost day must not produce a visible bar.
  const bars = svg.match(/class="cost-bar"/g) ?? [];
  assert.equal(bars.length, 3);
});

test('dailyCostSvg draws a mean line', () => {
  const svg = dailyCostSvg(lumina, days, 800, 300);
  assert.ok(svg.includes('stroke-dasharray'), 'mean line is dashed');
});

test('dailyCostSvg uses only theme colours', () => {
  for (const C of [lumina, meridian]) {
    const svg = dailyCostSvg(C, days, 800, 300);
    const hexes = new Set(svg.match(/#[0-9a-fA-F]{3,6}/g) ?? []);
    const allowed = new Set(Object.values(C).filter((v) => typeof v === 'string' && v.startsWith('#')));
    for (const h of hexes) assert.ok(allowed.has(h), `${h} is not a token in ${C.name}`);
  }
});

test('dailyCostSvg survives an empty day list and an all-zero month', () => {
  assert.ok(dailyCostSvg(lumina, [], 800, 300).startsWith('<svg '));
  const zeros = [{ date: '2026-08-01', cost: 0, requests: 0 }];
  assert.ok(dailyCostSvg(lumina, zeros, 800, 300).startsWith('<svg '));
});
