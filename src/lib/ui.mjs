// Shared UI kit: themed building blocks used by every page.
import { esc } from './format.mjs';

export const CANVAS = { w: 1440, h: 1080 };

export const dot = (color) => `<span class="dot" style="background:${color}"></span>`;

// Trend chip: cur vs prev, with the previous value in its own unit.
// upGood says whether an increase is the good direction for this metric.
export function deltaChip(C, cur, prev, upGood, periodLabel, fmt) {
  if (prev == null || prev <= 0) {
    return `<span class="delta neutral">${esc(periodLabel)}: n/a</span>`;
  }
  const pct = (cur - prev) / prev;
  const up = pct >= 0;
  const mag = Math.abs(pct) * 100;
  const text = mag >= 1000 ? '>999%' : `${mag < 10 ? mag.toFixed(1) : Math.round(mag)}%`;
  return `<span class="delta ${up === upGood ? 'good' : 'bad'}">${up ? '↑' : '↓'} ${text}` +
    ` <span class="delta-vs">vs ${esc(periodLabel)} (${fmt(prev)})</span></span>`;
}

export function tile(label, value, sub, delta = '') {
  return `<div class="card tile">
    <div class="tile-label">${esc(label)}</div>
    <div class="tile-value-row"><span class="tile-value">${value}</span>${delta}</div>
    <div class="tile-sub">${sub}</div>
  </div>`;
}

// Horizontal bar rows: [name, value][] sorted desc; the first row sets the scale.
export function listCard(title, entries, valueFmt) {
  const max = entries.length ? entries[0][1] : 0;
  const rows = entries.map(([name, v]) => `
    <div class="row">
      <div class="row-head"><span class="row-name">${esc(name)}</span><span class="row-val">${valueFmt(v)}</span></div>
      <div class="row-track"><div class="row-bar" style="width:${max > 0 ? Math.max(1, (v / max) * 100) : 0}%"></div></div>
    </div>`).join('');
  return `<div class="card list-card">
    <div class="card-title">${esc(title)}</div>
    ${entries.length ? rows : '<div class="empty">No data in range</div>'}
  </div>`;
}

export function segBar(segments) {
  const total = segments.reduce((a, s) => a + s.v, 0) || 1;
  const cells = segments.filter((s) => s.v > 0).map((s) =>
    `<div style="flex:${Math.max(s.v / total, 0.015)};background:${s.color}"></div>`).join('');
  return `<div class="segbar">${cells}</div>`;
}

// The title names whatever the page failed to load, so the wording stays the
// page's business and this kit stays feature-agnostic.
export function errorCard(message, title = 'Couldn’t load data') {
  return `<div class="card error-card">
      <div class="error-title">${esc(title)}</div>
      <div class="error-msg">${esc(message)}</div>
    </div>`;
}
