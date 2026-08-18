// Wakawaka — WakaTime AI Productivity Dashboard
// Zero-dependency Node server. Renders a 1440×1080 single-viewport dashboard
// fully server-side (inline SVG, no client JS) for headless screenshotting.
//
//   node server.mjs
//   open http://localhost:8787/?start=2026-08-05&end=2026-08-11
//
// Data: per-day WakaTime summaries cached as data/wakatime/YYYY-MM-DD.json.

import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTheme, themeNames } from './src/themes/index.mjs';
import { loadEnv } from './src/lib/env.mjs';
import { todayLocal, parseDateParam, addDays, datesBetween, fmtDayLabel, fmtRange, nowStamp } from './src/lib/dates.mjs';
import { esc, compact, fmtTime, fmtMoney } from './src/lib/format.mjs';
import { loadDays, aggregate } from './src/lib/wakatime.mjs';
import { ringSvg, dailySvg } from './src/lib/charts.mjs';
import { dot, deltaChip, tile, listCard, segBar } from './src/lib/ui.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(ROOT, 'data', 'wakatime');
const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const TZ = 'Asia/Jakarta';

const ENV = loadEnv(join(ROOT, '.env'));

// ---------------------------------------------------------------- markup ----
function renderPage(C, { start, end, agg, prev, periodDays, generatedAt, error }) {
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
          ${ringSvg(C, aiPct)}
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
          deltaChip(C, agg.totalSeconds, prev?.totalSeconds ?? null, true, `prev ${periodDays}d`, fmtTime))}
        ${tile('AI cost', fmtMoney(totalCost), costSub || 'no AI activity',
          deltaChip(C, totalCost, prevCost, false, `prev ${periodDays}d`, fmtMoney))}
        ${tile('Tokens', compact(totalTok),
          segBar([
            { v: agg.cachedTok, color: C.tokenDark },
            { v: agg.inputTok, color: C.tokenMid },
            { v: agg.outputTok, color: C.tokenLight },
          ]) + `<div class="seg-legend">${dot(C.tokenDark)}cached ${compact(agg.cachedTok)} ${dot(C.tokenMid)}input ${compact(agg.inputTok)} ${dot(C.tokenLight)}output ${compact(agg.outputTok)}</div>`,
          deltaChip(C, totalTok, prevTok, false, `prev ${periodDays}d`, compact))}
        ${tile('Prompts', `${agg.promptEvents.toLocaleString('en-US')}`,
          `${agg.sessions} sessions · avg ${compact(avgPrompt)} chars`,
          deltaChip(C, agg.promptEvents, prev?.promptEvents ?? null, true, `prev ${periodDays}d`, (v) => v.toLocaleString('en-US')))}
      </div>
    </section>

    <section class="card daily-card">
      <div class="card-title-row">
        <div class="card-title">AI vs human line additions by day</div>
        <div class="chart-legend">
          <span>${dot(C.ai)}AI additions</span>
          <span>${dot(C.humanBase ?? C.human)}Human additions</span>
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
<link href="${C.fontUrl}" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; }
  body {
    background: ${C.pagePlane};
    color: ${C.inkPrimary};
    font-family: ${C.fontBody};
  }
  .mono { font-family: ${C.fontMono}; font-weight: 500; }
  /* Fixed 1440×1080 canvas (the screenshot frame), scaled to fit the viewport.
     At exactly 1440×1080 the scale is 1 — pixel-identical for hermes. */
  .page {
    position: absolute; left: 0; top: 0; width: 1440px; height: 1080px;
    transform-origin: top left;
    display: flex; flex-direction: column; padding: 22px 28px; gap: 20px;
  }
  .card {
    background: ${C.surface}; border: 1px solid ${C.border}; border-radius: ${C.radiusCard};
    box-shadow: ${C.cardShadow};
    padding: 18px 24px;
  }
  header { display: flex; align-items: center; justify-content: space-between; height: ${C.headerH}; flex: none; }
  .h-title { font-size: ${C.titleSize}; font-weight: 700; letter-spacing: ${C.titleTracking}; line-height: 1.1; }
  .h-sub { font-size: 13px; color: ${C.inkSecondary}; margin-top: 3px; }
  .h-badge {
    background: ${C.badgeBg}; border: 1px solid ${C.border}; border-radius: 999px;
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
  .legend-val { margin-left: auto; color: ${C.inkPrimary}; font-family: ${C.fontMono}; font-weight: 500; font-size: 12.5px; }
  .legend-note { font-size: 11px; color: ${C.inkMuted}; margin-top: 2px; }

  .tiles { display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
  .tile { display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 10px 24px; min-height: 0; }
  .tile-label { font-size: 12px; font-weight: 600; color: ${C.inkSecondary}; letter-spacing: .08em; text-transform: uppercase; }
  .tile-value-row { display: flex; align-items: baseline; gap: 10px; }
  .tile-value { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
  .delta { font-size: 12px; font-weight: 600; white-space: nowrap; }
  .delta.good { color: ${C.good}; }
  .delta.bad { color: ${C.bad}; }
  .delta.neutral { color: ${C.inkMuted}; font-weight: 500; }
  .delta-vs { color: ${C.inkMuted}; font-weight: 500; }
  .tile-sub { font-size: 12px; color: ${C.inkSecondary}; }
  .segbar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; margin: 5px 0 4px; }
  .seg-legend { font-size: 11px; color: ${C.inkSecondary}; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-family: ${C.fontMono}; font-weight: 500; }

  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 3px; flex: none; }

  .daily-card { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .card-title { font-size: ${C.cardTitleSize}; font-weight: 600; line-height: 1.25; }
  .list-card .card-title {
    font-size: ${C.listTitleSize}; text-transform: ${C.listTitleCaps};
    letter-spacing: ${C.listTitleTracking}; color: ${C.listTitleColor};
  }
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
  .row-val { color: ${C.inkSecondary}; white-space: nowrap; font-family: ${C.fontMono}; font-weight: 500; font-size: 12px; }
  .row-track { height: ${C.rowBarH}; background: ${C.track}; border-radius: 999px; }
  .row-bar { height: ${C.rowBarH}; background: ${C.ai}; border-radius: 999px; }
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

  const C = resolveTheme(url.searchParams.get('theme'), ENV.THEME); // ?theme= overrides THEME in .env

  const today = todayLocal(TZ);
  let end = parseDateParam(url.searchParams.get('end')) ?? today;
  let start = parseDateParam(url.searchParams.get('start')) ?? addDays(end, -6);
  if (start > end) [start, end] = [end, start];
  if (end > today) end = today;
  if (start > end) start = end;

  const generatedAt = nowStamp(TZ);

  const opts = { apiKey: ENV.WAKATIME_API_KEY, dataDir: DATA_DIR, tz: TZ };
  let agg = null, prev = null, error = null;
  const dates = datesBetween(start, end);
  try {
    agg = aggregate(dates, await loadDays(dates, opts));
  } catch (e) {
    error = e.message;
  }
  if (agg && !error) {
    // Previous period of equal length, ending the day before `start`.
    try {
      const prevDates = datesBetween(addDays(start, -dates.length), addDays(start, -1));
      const prevAgg = aggregate(prevDates, await loadDays(prevDates, opts));
      if (prevAgg.activeDays > 0) prev = prevAgg; // all-empty → treat as n/a
    } catch { /* prev unavailable (e.g. outside free-plan history) → n/a */ }
  }

  let html = renderPage(C, { start, end, agg, prev, periodDays: dates.length, generatedAt, error });
  if (agg && !error) {
    // Daily chart needs the slot's pixel box: 1344 wide card interior; height set
    // by flex — computed as page 1080 minus fixed rows (see CSS heights).
    const titleRow = Math.max(28, parseInt(C.cardTitleSize, 10) + 10); // card title + margin
    const chartW = 1440 - 56 - 48;            // page pad + card pad (24px sides)
    const chartH = 1080 - 44 - parseInt(C.headerH, 10) - 240 - 286 - 13 - 20 * 4 - 36 - titleRow; // pads, header, hero, bottom, footer, gaps, card pad+title
    html = html.replace('<div id="daily-slot"></div>',
      `<div id="daily-slot">${dailySvg(C, agg.days, chartW, chartH)}</div>`);
  }

  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});

server.listen(PORT, () => {
  console.log(`Wakawaka dashboard → http://localhost:${PORT}/?start=YYYY-MM-DD&end=YYYY-MM-DD`);
});
