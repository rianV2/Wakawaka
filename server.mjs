// Wakawaka — WakaTime AI Productivity Dashboard
// Zero-dependency Node server. Renders a 1440×1080 single-viewport dashboard
// fully server-side (inline SVG, no client JS) for headless screenshotting.
//
//   node server.mjs
//   open http://localhost:8787/?start=2026-08-05&end=2026-08-11
//
// Data: per-day WakaTime summaries cached as data/YYYY-MM-DD.json.

import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(ROOT, 'data');
const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const TZ = 'Asia/Jakarta';

// ---------------------------------------------------------------- palette ---
// Lumina style guide (stitch_refined_light_dashboard_ui/DESIGN.md), chart
// colors CVD-validated: blue #2563eb = AI series, rose #ba1a1a = human series
// (the mock's pale error-container fails contrast as a bar fill).
const C = {
  pagePlane: '#f7f9fb',   // background
  surface: '#ffffff',     // surface-container-lowest
  inkPrimary: '#191c1e',  // on-surface
  inkSecondary: '#434655',// on-surface-variant
  inkMuted: '#737686',    // outline
  grid: '#e6e8ea',        // surface-container-high
  baseline: '#c3c6d7',    // outline-variant
  border: '#e2e8f0',
  ai: '#2563eb',          // primary-container — main data series
  human: '#ba1a1a',       // error (rose) — human series
  ringTrack: '#dbe1ff',   // primary-fixed (meter track, not a data mark)
  blueDark: '#004ac6',    // primary — tint stack: cached
  blueMid: '#2563eb',     //           tint stack: input
  blueLight: '#7fa3f0',   //           tint stack: output + hours strip
  track: '#f1f5f9',       // data-bar background track
  good: '#006242',        // tertiary (emerald) — positive trend
  bad: '#ba1a1a',         // error (rose) — negative trend
};

// ------------------------------------------------------------------- env ----
function loadEnv() {
  const env = {};
  try {
    for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/i);
      if (m) env[m[1]] = m[2];
    }
  } catch { /* missing .env handled at request time */ }
  return env;
}
const ENV = loadEnv();

// ------------------------------------------------------------------ dates ---
const todayLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

function parseDateParam(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function datesBetween(start, end) {
  const out = [];
  for (let d = start; d <= end && out.length < 92; d = addDays(d, 1)) out.push(d);
  return out;
}
function fmtDayLabel(iso) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function fmtRange(start, end) {
  const y = end.slice(0, 4);
  return `${fmtDayLabel(start)} – ${fmtDayLabel(end)}, ${y}`;
}

// ------------------------------------------------------------------ data ----
async function fetchSummaries(start, end) {
  const key = ENV.WAKATIME_API_KEY;
  if (!key) throw new Error('WAKATIME_API_KEY missing from .env');
  const url = `https://api.wakatime.com/api/v1/users/current/summaries?start=${start}&end=${end}`;
  const res = await fetch(url, {
    headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') },
  });
  if (!res.ok) throw new Error(`WakaTime API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).data ?? [];
}

// For each day: cache hit unless it's today (still accumulating).
async function loadDays(dates) {
  mkdirSync(DATA_DIR, { recursive: true });
  const today = todayLocal();
  const byDate = new Map();
  const missing = [];
  for (const d of dates) {
    const file = join(DATA_DIR, `${d}.json`);
    if (d !== today && existsSync(file)) {
      try { byDate.set(d, JSON.parse(readFileSync(file, 'utf8'))); continue; } catch { /* refetch */ }
    }
    missing.push(d);
  }
  if (missing.length) {
    const fetched = await fetchSummaries(missing[0], missing[missing.length - 1]);
    for (const day of fetched) {
      const d = day?.range?.date;
      if (!d || !dates.includes(d)) continue;
      byDate.set(d, day);
      writeFileSync(join(DATA_DIR, `${d}.json`), JSON.stringify(day));
    }
  }
  return byDate;
}

function mergeNamed(target, list, field = 'total_seconds') {
  for (const item of list ?? []) {
    target.set(item.name, (target.get(item.name) ?? 0) + (item[field] ?? 0));
  }
}

function aggregate(dates, byDate) {
  const agg = {
    days: [], totalSeconds: 0,
    aiAdd: 0, aiDel: 0, humanAdd: 0, humanDel: 0,
    inputTok: 0, cachedTok: 0, outputTok: 0,
    promptEvents: 0, promptChars: 0, sessions: 0,
    modelLines: new Map(), modelCosts: new Map(),
    projects: new Map(), languages: new Map(),
    activeDays: 0, bestDay: null,
  };
  for (const d of dates) {
    const day = byDate.get(d);
    const g = day?.grand_total ?? {};
    const secs = g.total_seconds ?? 0;
    const row = {
      date: d,
      seconds: secs,
      aiAdd: g.ai_additions ?? 0,
      humanAdd: g.human_additions ?? 0,
      noData: !day,
    };
    agg.days.push(row);
    agg.totalSeconds += secs;
    if (secs > 0) agg.activeDays++;
    if (!agg.bestDay || secs > agg.bestDay.seconds) agg.bestDay = row;
    agg.aiAdd += g.ai_additions ?? 0;
    agg.aiDel += g.ai_deletions ?? 0;
    agg.humanAdd += g.human_additions ?? 0;
    agg.humanDel += g.human_deletions ?? 0;
    agg.inputTok += g.ai_input_tokens ?? 0;
    agg.cachedTok += g.ai_cached_input_tokens ?? 0;
    agg.outputTok += g.ai_output_tokens ?? 0;
    agg.promptEvents += g.ai_prompt_events_total ?? 0;
    agg.promptChars += g.ai_prompt_length_sum ?? 0;
    agg.sessions += g.ai_sessions ?? 0;
    for (const [name, v] of Object.entries(g.ai_model_line_changes ?? {})) {
      agg.modelLines.set(name, (agg.modelLines.get(name) ?? 0) + v);
    }
    for (const [name, v] of Object.entries(g.ai_model_costs ?? {})) {
      agg.modelCosts.set(name, (agg.modelCosts.get(name) ?? 0) + v);
    }
    mergeNamed(agg.projects, day?.projects);
    mergeNamed(agg.languages, day?.languages);
  }
  return agg;
}

// ---------------------------------------------------------------- format ----
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function compact(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}
function fmtTime(seconds) {
  let h = Math.floor(seconds / 3600);
  let m = Math.round((seconds % 3600) / 60);
  if (m === 60) { h += 1; m = 0; }
  if (h === 0 && m === 0) return '0m';
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}
function fmtMoney(n) {
  return '$' + (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2));
}
function niceCeil(v) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

// ------------------------------------------------------------------ SVG -----
function ringSvg(pct, size = 148, stroke = 14) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, pct)) * c;
  const cx = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${C.ringTrack}" stroke-width="${stroke}"/>
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${C.ai}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${filled} ${c - filled}"
      transform="rotate(-90 ${cx} ${cx})"/>
  </svg>`;
}

// Stacked AI/human additions per day + aligned coding-hours strip, shared x.
function dailySvg(days, width, height) {
  const GUTTER = 52, PAD_R = 12, TOP = 14;
  const plotW = width - GUTTER - PAD_R;
  const hoursH = 64, dateH = 22, gapPanels = 30, hoursTitleH = 16;
  const mainH = height - TOP - hoursH - dateH - gapPanels - hoursTitleH;
  const band = plotW / days.length;
  const barW = Math.min(44, band * 0.55);

  const maxLines = niceCeil(Math.max(1, ...days.map((d) => d.aiAdd + d.humanAdd)));
  const maxHours = niceCeil(Math.max(0.5, ...days.map((d) => d.seconds / 3600)));
  const dense = days.length > 10;

  let s = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Geist,system-ui,-apple-system,'Segoe UI',sans-serif">`;

  // gridlines + ticks (main panel)
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = (maxLines / ticks) * i;
    const y = TOP + mainH - (v / maxLines) * mainH;
    s += `<line x1="${GUTTER}" y1="${y}" x2="${width - PAD_R}" y2="${y}" stroke="${i === 0 ? C.baseline : C.grid}" stroke-width="1"/>`;
    s += `<text x="${GUTTER - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="${C.inkMuted}">${v >= 1000 ? compact(v) : Math.round(v)}</text>`;
  }

  const hoursTop = TOP + mainH + gapPanels + hoursTitleH;
  s += `<text x="${GUTTER}" y="${TOP + mainH + gapPanels + 2}" font-size="11" font-weight="600" fill="${C.inkMuted}" letter-spacing=".04em">CODING HOURS PER DAY</text>`;
  // hours strip gets its own gridlines + tick labels (0 / mid / max)
  const hoursPlotH = hoursH - 16;
  for (let i = 0; i <= 2; i++) {
    const v = (maxHours / 2) * i;
    const y = hoursTop + hoursH - (v / maxHours) * hoursPlotH;
    s += `<line x1="${GUTTER}" y1="${y}" x2="${width - PAD_R}" y2="${y}" stroke="${i === 0 ? C.baseline : C.grid}" stroke-width="1"/>`;
    s += `<text x="${GUTTER - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="${C.inkMuted}">${+v.toFixed(1)}h</text>`;
  }

  days.forEach((d, i) => {
    const cx = GUTTER + band * i + band / 2;
    const x = cx - barW / 2;
    const total = d.aiAdd + d.humanAdd;

    // --- main panel: stacked flush — human at baseline (square), AI stuck
    // directly on top with a 2px rounded cap (style guide bar radius)
    const humanH = (d.humanAdd / maxLines) * mainH;
    const aiH = (d.aiAdd / maxLines) * mainH;
    const baseY = TOP + mainH;
    if (humanH > 0.5) {
      s += `<rect x="${x}" y="${baseY - humanH}" width="${barW}" height="${humanH}" fill="${C.human}"/>`;
    }
    if (aiH > 0.5) {
      const y = baseY - humanH - aiH;
      s += `<rect x="${x}" y="${y}" width="${barW}" height="${aiH}" rx="2" fill="${C.ai}"/>`;
      s += `<rect x="${x}" y="${y + Math.min(2, aiH)}" width="${barW}" height="${Math.max(0, aiH - Math.min(2, aiH))}" fill="${C.ai}"/>`;
    }
    // value label on every bar
    if (!d.noData) {
      const y = baseY - humanH - aiH - 7;
      s += `<text x="${cx}" y="${y}" text-anchor="middle" font-size="12" font-weight="500" fill="${C.inkSecondary}">${compact(total)}</text>`;
    } else {
      s += `<text x="${cx}" y="${baseY - 6}" text-anchor="middle" font-size="10" fill="${C.inkMuted}">·</text>`;
    }

    // --- hours strip
    const hh = ((d.seconds / 3600) / maxHours) * hoursPlotH;
    if (hh > 0.5) {
      s += `<rect x="${x}" y="${hoursTop + hoursH - hh}" width="${barW}" height="${hh}" rx="2" fill="${C.blueLight}"/>`;
    }
    if (d.seconds > 0) {
      const label = dense ? `${+(d.seconds / 3600).toFixed(1)}h` : fmtTime(d.seconds);
      s += `<text x="${cx}" y="${hoursTop + hoursH - hh - 5}" text-anchor="middle" font-size="12" font-weight="500" fill="${C.inkSecondary}">${label}</text>`;
    }

    // --- date axis (shared)
    const every = days.length > 10 ? 2 : 1;
    if (i % every === 0) {
      s += `<text x="${cx}" y="${height - 6}" text-anchor="middle" font-size="12" fill="${C.inkMuted}">${fmtDayLabel(d.date)}</text>`;
    }
  });

  s += '</svg>';
  return s;
}

// ---------------------------------------------------------------- markup ----
const dot = (color) => `<span class="dot" style="background:${color}"></span>`;

// Delta vs the previous period of equal length. upGood: whether an increase
// is the good direction for this metric (time/prompts yes, cost/tokens no).
function deltaChip(cur, prev, upGood, days, fmt) {
  const period = `prev ${days}d`;
  if (prev == null || prev <= 0) {
    return `<span class="delta neutral">${period}: n/a</span>`;
  }
  const pct = (cur - prev) / prev;
  const up = pct >= 0;
  const mag = Math.abs(pct) * 100;
  const text = mag >= 1000 ? '>999%' : `${mag < 10 ? mag.toFixed(1) : Math.round(mag)}%`;
  return `<span class="delta ${up === upGood ? 'good' : 'bad'}">${up ? '↑' : '↓'} ${text} <span class="delta-vs">vs ${period} (${fmt(prev)})</span></span>`;
}

function tile(label, value, sub, delta = '') {
  return `<div class="card tile">
    <div class="tile-label">${esc(label)}</div>
    <div class="tile-value-row"><span class="tile-value">${value}</span>${delta}</div>
    <div class="tile-sub">${sub}</div>
  </div>`;
}

function hbarRows(entries, valueFmt, max) {
  return entries.map(([name, v]) => `
    <div class="row">
      <div class="row-head"><span class="row-name">${esc(name)}</span><span class="row-val">${valueFmt(v)}</span></div>
      <div class="row-track"><div class="row-bar" style="width:${max > 0 ? Math.max(1, (v / max) * 100) : 0}%"></div></div>
    </div>`).join('');
}

function listCard(title, entries, valueFmt) {
  const max = entries.length ? entries[0][1] : 0;
  return `<div class="card list-card">
    <div class="card-title">${esc(title)}</div>
    ${entries.length ? hbarRows(entries, valueFmt, max) : '<div class="empty">No data in range</div>'}
  </div>`;
}

function segBar(segments) {
  const total = segments.reduce((a, s) => a + s.v, 0) || 1;
  const cells = segments.filter((s) => s.v > 0).map((s) =>
    `<div style="flex:${Math.max(s.v / total, 0.015)};background:${s.color}"></div>`).join('');
  return `<div class="segbar">${cells}</div>`;
}

function renderPage({ start, end, agg, prev, periodDays, generatedAt, error }) {
  const aiLines = agg ? agg.aiAdd + agg.aiDel : 0;
  const humanLines = agg ? agg.humanAdd + agg.humanDel : 0;
  const aiPct = aiLines + humanLines > 0 ? aiLines / (aiLines + humanLines) : 0;
  const totalCost = agg ? [...agg.modelCosts.values()].reduce((a, b) => a + b, 0) : 0;
  const totalTok = agg ? agg.inputTok + agg.cachedTok + agg.outputTok : 0;
  const avgSecs = agg && agg.activeDays > 0 ? agg.totalSeconds / agg.activeDays : 0;
  const avgPrompt = agg && agg.promptEvents > 0 ? agg.promptChars / agg.promptEvents : 0;

  const prevCost = prev ? [...prev.modelCosts.values()].reduce((a, b) => a + b, 0) : null;
  const prevTok = prev ? prev.inputTok + prev.cachedTok + prev.outputTok : null;

  const top = (map, n = 6) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const models = agg ? top(agg.modelCosts, 6).map(([name]) => [name, { lines: agg.modelLines.get(name) ?? 0, cost: agg.modelCosts.get(name) ?? 0 }]) : [];
  const maxModelCost = models.length ? Math.max(...models.map(([, m]) => m.cost)) : 0;

  const costSub = agg ? top(agg.modelCosts, 3).map(([name, v]) => `${esc(name)} ${fmtMoney(v)}`).join(' · ') : '';

  const body = error ? `
    <div class="card error-card">
      <div class="error-title">Couldn’t load WakaTime data</div>
      <div class="error-msg">${esc(error)}</div>
    </div>` : `
    <section class="hero">
      <div class="card ring-card">
        <div class="ring-wrap">
          ${ringSvg(aiPct)}
          <div class="ring-center"><div class="ring-pct">${Math.round(aiPct * 100)}%</div><div class="ring-cap">AI-driven</div></div>
        </div>
        <div class="ring-legend">
          <div class="legend-row">${dot(C.ai)}<span class="legend-name">AI lines</span><span class="legend-val">${compact(aiLines)}</span></div>
          <div class="legend-row">${dot(C.human)}<span class="legend-name">Human lines</span><span class="legend-val">${compact(humanLines)}</span></div>
          <div class="legend-note">of ${compact(aiLines + humanLines)} line changes</div>
        </div>
      </div>
      <div class="tiles">
        ${tile('Coding time', fmtTime(agg.totalSeconds),
          `avg ${fmtTime(avgSecs)}/active day${agg.bestDay && agg.bestDay.seconds > 0 ? ` · best ${fmtDayLabel(agg.bestDay.date)} ${fmtTime(agg.bestDay.seconds)}` : ''}`,
          deltaChip(agg.totalSeconds, prev?.totalSeconds ?? null, true, periodDays, fmtTime))}
        ${tile('AI cost', fmtMoney(totalCost), costSub || 'no AI activity',
          deltaChip(totalCost, prevCost, false, periodDays, fmtMoney))}
        ${tile('Tokens', compact(totalTok),
          segBar([
            { v: agg.cachedTok, color: C.blueDark },
            { v: agg.inputTok, color: C.blueMid },
            { v: agg.outputTok, color: C.blueLight },
          ]) + `<div class="seg-legend">${dot(C.blueDark)}cached ${compact(agg.cachedTok)} ${dot(C.blueMid)}input ${compact(agg.inputTok)} ${dot(C.blueLight)}output ${compact(agg.outputTok)}</div>`,
          deltaChip(totalTok, prevTok, false, periodDays, compact))}
        ${tile('Prompts', `${agg.promptEvents.toLocaleString('en-US')}`,
          `${agg.sessions} sessions · avg ${compact(avgPrompt)} chars`,
          deltaChip(agg.promptEvents, prev?.promptEvents ?? null, true, periodDays, (v) => v.toLocaleString('en-US')))}
      </div>
    </section>

    <section class="card daily-card">
      <div class="card-title-row">
        <div class="card-title">AI vs human line additions by day</div>
        <div class="chart-legend">
          <span>${dot(C.ai)}AI additions</span>
          <span>${dot(C.human)}Human additions</span>
        </div>
      </div>
      <div id="daily-slot"></div>
    </section>

    <section class="bottom">
      ${listCard('Top projects', top(agg.projects), (v) => fmtTime(v))}
      ${listCard('Top languages', top(agg.languages), (v) => fmtTime(v))}
      <div class="card list-card">
        <div class="card-title">AI models</div>
        ${models.length ? models.map(([name, m]) => `
          <div class="row">
            <div class="row-head"><span class="row-name">${esc(name)}</span><span class="row-val">${compact(m.lines)} lines · ${fmtMoney(m.cost)}</span></div>
            <div class="row-track"><div class="row-bar" style="width:${maxModelCost > 0 ? Math.max(1, (m.cost / maxModelCost) * 100) : 0}%"></div></div>
          </div>`).join('') : '<div class="empty">No AI activity in range</div>'}
      </div>
    </section>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Wakawaka — Productivity Report</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; }
  body {
    background: ${C.pagePlane};
    color: ${C.inkPrimary};
    font-family: "Geist", system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .mono { font-family: "JetBrains Mono", ui-monospace, monospace; font-weight: 500; }
  /* Fixed 1440×1080 canvas (the screenshot frame), scaled to fit the viewport.
     At exactly 1440×1080 the scale is 1 — pixel-identical for hermes. */
  .page {
    position: absolute; left: 0; top: 0; width: 1440px; height: 1080px;
    transform-origin: top left;
    display: flex; flex-direction: column; padding: 22px 28px; gap: 20px;
  }
  .card {
    background: ${C.surface}; border: 1px solid ${C.border}; border-radius: 16px;
    box-shadow: 0 1px 3px rgba(0,0,0,.05), 0 10px 15px -3px rgba(0,0,0,.03);
    padding: 18px 24px;
  }
  header { display: flex; align-items: center; justify-content: space-between; height: 48px; flex: none; }
  .h-title { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.1; }
  .h-sub { font-size: 13px; color: ${C.inkSecondary}; margin-top: 3px; }
  .h-badge {
    background: #f8fafc; border: 1px solid ${C.border}; border-radius: 999px;
    padding: 8px 16px; font-size: 14px; color: ${C.inkSecondary};
  }
  .h-badge b { color: ${C.inkPrimary}; font-weight: 650; }

  .hero { display: grid; grid-template-columns: 330px 1fr; gap: 20px; height: 240px; flex: none; }
  .ring-card { display: flex; align-items: center; gap: 20px; }
  .ring-wrap { position: relative; width: 148px; height: 148px; flex: none; }
  .ring-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .ring-pct { font-size: 36px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.1; }
  .ring-cap { font-size: 11px; color: ${C.inkMuted}; }
  .ring-legend { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .legend-row { display: flex; align-items: center; gap: 7px; font-size: 13px; color: ${C.inkSecondary}; white-space: nowrap; }
  .legend-val { margin-left: auto; color: ${C.inkPrimary}; font-family: "JetBrains Mono", ui-monospace, monospace; font-weight: 500; font-size: 12.5px; }
  .legend-note { font-size: 11px; color: ${C.inkMuted}; margin-top: 2px; }

  .tiles { display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
  .tile { display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 10px 24px; min-height: 0; }
  .tile-label { font-size: 12px; font-weight: 500; color: ${C.inkMuted}; letter-spacing: .05em; text-transform: uppercase; }
  .tile-value-row { display: flex; align-items: baseline; gap: 10px; }
  .tile-value { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
  .delta { font-size: 12px; font-weight: 600; white-space: nowrap; }
  .delta.good { color: ${C.good}; }
  .delta.bad { color: ${C.bad}; }
  .delta.neutral { color: ${C.inkMuted}; font-weight: 500; }
  .delta-vs { color: ${C.inkMuted}; font-weight: 500; }
  .tile-sub { font-size: 12px; color: ${C.inkSecondary}; }
  .segbar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; margin: 5px 0 4px; }
  .seg-legend { font-size: 11px; color: ${C.inkSecondary}; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-family: "JetBrains Mono", ui-monospace, monospace; font-weight: 500; }

  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 3px; flex: none; }

  .daily-card { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .card-title { font-size: 18px; font-weight: 600; line-height: 24px; }
  .card-title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
  .chart-legend { display: flex; gap: 16px; font-size: 13px; color: ${C.inkSecondary}; }
  .chart-legend span { display: inline-flex; align-items: center; gap: 4px; }
  #daily-slot { flex: 1; min-height: 0; }

  .bottom { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; height: 286px; flex: none; }
  .list-card { display: flex; flex-direction: column; gap: 9px; overflow: hidden; }
  .list-card .card-title { margin-bottom: 2px; }
  .row { display: flex; flex-direction: column; gap: 4px; }
  .row-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 13px; }
  .row-name { color: ${C.inkPrimary}; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: 10px; }
  .row-val { color: ${C.inkSecondary}; white-space: nowrap; font-family: "JetBrains Mono", ui-monospace, monospace; font-weight: 500; font-size: 12px; }
  .row-track { height: 8px; background: ${C.track}; border-radius: 999px; }
  .row-bar { height: 8px; background: ${C.ai}; border-radius: 999px; }
  .empty { font-size: 13px; color: ${C.inkMuted}; padding: 12px 0; }

  footer { display: flex; justify-content: space-between; font-size: 11px; color: ${C.inkMuted}; flex: none; }

  .error-card { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
  .error-title { font-size: 20px; font-weight: 700; }
  .error-msg { font-size: 13px; color: ${C.inkSecondary}; max-width: 700px; text-align: center; }
</style></head>
<body>
  <div class="page">
    <header>
      <div>
        <div class="h-title">Productivity Report</div>
        <div class="h-sub">${esc(fmtRange(start, end))} · ${TZ.replace('_', ' ')}</div>
      </div>
      ${agg ? `<div class="h-badge"><b>${fmtTime(agg.totalSeconds)}</b> coding · <b>${agg.activeDays}</b> active day${agg.activeDays === 1 ? '' : 's'}</div>` : ''}
    </header>
    ${body}
    <footer>
      <span>Wakawaka · data from WakaTime API</span>
      <span>generated ${esc(generatedAt)}</span>
    </footer>
  </div>
  <script>
    (function () {
      var page = document.querySelector('.page');
      function fit() {
        var s = Math.min(innerWidth / 1440, innerHeight / 1080);
        page.style.transform = 'scale(' + s + ')';
        page.style.left = Math.max(0, (innerWidth - 1440 * s) / 2) + 'px';
        page.style.top = Math.max(0, (innerHeight - 1080 * s) / 2) + 'px';
      }
      fit();
      addEventListener('resize', fit);
    })();
  </script>
</body></html>`;
}

// ---------------------------------------------------------------- server ----
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname !== '/') { res.writeHead(404).end('not found'); return; }

  const today = todayLocal();
  let end = parseDateParam(url.searchParams.get('end')) ?? today;
  let start = parseDateParam(url.searchParams.get('start')) ?? addDays(end, -6);
  if (start > end) [start, end] = [end, start];
  if (end > today) end = today;
  if (start > end) start = end;

  const generatedAt = new Date().toLocaleString('en-US', {
    timeZone: TZ, dateStyle: 'medium', timeStyle: 'short',
  }) + ' WIB';

  let agg = null, prev = null, error = null;
  const dates = datesBetween(start, end);
  try {
    agg = aggregate(dates, await loadDays(dates));
  } catch (e) {
    error = e.message;
  }
  if (agg && !error) {
    // Previous period of equal length, ending the day before `start`.
    try {
      const prevDates = datesBetween(addDays(start, -dates.length), addDays(start, -1));
      const prevAgg = aggregate(prevDates, await loadDays(prevDates));
      if (prevAgg.activeDays > 0) prev = prevAgg; // all-empty → treat as n/a
    } catch { /* prev unavailable (e.g. outside free-plan history) → n/a */ }
  }

  let html = renderPage({ start, end, agg, prev, periodDays: dates.length, generatedAt, error });
  if (agg && !error) {
    // Daily chart needs the slot's pixel box: 1344 wide card interior; height set
    // by flex — computed as page 1080 minus fixed rows (see CSS heights).
    const chartW = 1440 - 56 - 48;            // page pad + card pad (24px sides)
    const chartH = 1080 - 44 - 48 - 240 - 286 - 13 - 20 * 4 - 36 - 28; // pads, header, hero, bottom, footer, gaps, card pad+title
    html = html.replace('<div id="daily-slot"></div>',
      `<div id="daily-slot">${dailySvg(agg.days, chartW, chartH)}</div>`);
  }

  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});

server.listen(PORT, () => {
  console.log(`Wakawaka dashboard → http://localhost:${PORT}/?start=YYYY-MM-DD&end=YYYY-MM-DD`);
});
