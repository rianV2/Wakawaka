// test/render.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import lumina from '../src/themes/lumina.mjs';
import meridian from '../src/themes/meridian.mjs';
import { ringSvg, dailySvg } from '../src/lib/charts.mjs';
import { renderShell, pageHeader } from '../src/lib/shell.mjs';
import { deltaChip, tile, listCard, segBar, CANVAS } from '../src/lib/ui.mjs';
import { fmtTime } from '../src/lib/format.mjs';

const DAYS = [
  { date: '2026-08-10', seconds: 3600, aiAdd: 1500, humanAdd: 2, noData: false },
  { date: '2026-08-11', seconds: 7200, aiAdd: 5800, humanAdd: 0, noData: false },
];

test('charts take the theme explicitly and use its colors', () => {
  const ring = ringSvg(meridian, 0.99);
  assert.ok(ring.startsWith('<svg'));
  assert.ok(ring.includes(meridian.ai), 'ring must use the theme series color');

  const lum = ringSvg(lumina, 0.99);
  assert.ok(lum.includes(lumina.ai));
  assert.ok(!lum.includes(meridian.ai), 'themes must not bleed into each other');
});

test('daily chart labels every bar and both axes', () => {
  const svg = dailySvg(meridian, DAYS, 1336, 327);
  assert.ok(svg.includes('CODING HOURS PER DAY'));
  assert.ok(svg.includes('1.5K'), 'each bar carries its value');
  assert.ok(svg.includes('5.8K'));
  assert.ok(svg.includes('Aug 10') && svg.includes('Aug 11'));
});

test('daily chart survives an all-zero range', () => {
  const svg = dailySvg(lumina, [{ date: '2026-08-10', seconds: 0, aiAdd: 0, humanAdd: 0, noData: true }], 800, 300);
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
  assert.ok(!svg.includes('NaN'), 'no NaN may reach the output');
});

test('deltaChip reports direction, magnitude, and the previous value', () => {
  const up = deltaChip(lumina, 200, 100, true, 'prev 7d', (v) => String(v));
  assert.ok(up.includes('↑') && up.includes('100%') && up.includes('(100)'));
  assert.ok(up.includes('class="delta good"'), 'up is good for this metric');

  const bad = deltaChip(lumina, 200, 100, false, 'prev 7d', (v) => String(v));
  assert.ok(bad.includes('class="delta bad"'));

  const none = deltaChip(lumina, 200, null, true, 'prev 7d', String);
  assert.ok(none.includes('n/a'), 'missing history reads n/a, never Infinity');
  assert.ok(!none.includes('Infinity'));
});

test('ui pieces escape untrusted text', () => {
  const card = listCard('<b>t</b>', [['<script>', 5]], fmtTime);
  assert.ok(!card.includes('<script>'));
  assert.ok(card.includes('&lt;script&gt;'));
});

test('shell emits one canvas at the fixed size with theme fonts', () => {
  const html = renderShell({
    C: meridian, title: 'T', body: pageHeader({ title: 'T', subtitle: 'S' }),
    footerLeft: 'L', footerRight: 'R',
  });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes(`width: ${CANVAS.w}px`));
  assert.ok(html.includes(`height: ${CANVAS.h}px`));
  assert.ok(html.includes(meridian.fontUrl));
  assert.ok(html.includes(meridian.pagePlane));
});

// The fit script is shared by every page, but only the dashboard is canvas-
// sized. A script that divides by the CANVAS constants mis-scales any page
// that sets its own width (e.g. /news at ?cols=1 or ?cols=4), so it must scale
// from the page's own measured box instead.
test('the fit script scales from the measured page, not a fixed canvas', () => {
  const html = renderShell({
    C: meridian, title: 'T', body: 'B', footerLeft: 'L', footerRight: 'R',
  });
  const script = html.slice(html.lastIndexOf('<script>'));

  // It must measure the element it is about to transform.
  assert.match(script, /page\.offset(Width|Height)/,
    'fit must read the page’s rendered size');
  assert.ok(script.includes('page.offsetWidth') && script.includes('page.offsetHeight'),
    'both axes must come from the measurement, not just one');

  // And it must not divide the viewport by a baked-in canvas size — that is
  // exactly the bug: a 2620px news sheet scaled as if it were CANVAS.w wide.
  assert.doesNotMatch(script, new RegExp(`innerWidth\\s*/\\s*${CANVAS.w}`),
    'width must not be hardcoded to the canvas');
  assert.doesNotMatch(script, new RegExp(`innerHeight\\s*/\\s*${CANVAS.h}`),
    'height must not be hardcoded to the canvas');
  assert.ok(!script.includes(String(CANVAS.w)) && !script.includes(String(CANVAS.h)),
    'no canvas dimension may appear in the fit script at all');
});

test('segBar renders one cell per non-zero segment', () => {
  const bar = segBar([{ v: 10, color: '#111' }, { v: 0, color: '#222' }, { v: 5, color: '#333' }]);
  assert.equal((bar.match(/<div style="flex:/g) || []).length, 2);
});
