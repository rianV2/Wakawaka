// WakaTime productivity report for a date range.
// Renders the fixed 1440×1080 dashboard: an AI-share ring, headline tiles,
// a daily AI-vs-human chart, and top projects/languages/models.
import { join } from 'node:path';
import { parseDateParam, addDays, datesBetween, todayLocal, fmtRange, fmtDayLabel, nowStamp } from '../lib/dates.mjs';
import { esc, compact, fmtTime, fmtMoney } from '../lib/format.mjs';
import { loadDays, aggregate } from '../lib/wakatime.mjs';
import { ringSvg, dailySvg } from '../lib/charts.mjs';
import { renderShell, pageHeader } from '../lib/shell.mjs';
import { tile, listCard, segBar, dot, deltaChip, errorCard, CANVAS } from '../lib/ui.mjs';

export const route = '/wakatime';
export const title = 'Productivity Report';
export const params = [
  { name: 'start', desc: 'start date (YYYY-MM-DD or datetime)', example: '2026-08-05' },
  { name: 'end', desc: 'end date, defaults to today', example: '2026-08-11' },
  { name: 'theme', desc: 'theme override for this render', example: 'meridian' },
];

// Layout rules specific to this page; the shell owns the base sheet. These land
// in named slots so each rule sits beside the base rule it refines. Colors come
// from the theme token, never a literal.
const pageCss = (C) => ({
  afterHeader: `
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

  .tiles { display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }`,
  beforeCardTitle: `
  .daily-card { flex: 1; min-height: 0; display: flex; flex-direction: column; }`,
  afterCardTitleRow: `  .chart-legend { display: flex; gap: 16px; font-size: 13px; color: ${C.inkSecondary}; }
  .chart-legend span { display: inline-flex; align-items: center; gap: 4px; }
  #daily-slot { flex: 1; min-height: 0; }

  .bottom { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; height: 286px; flex: none; }`,
});

function resolveRange(query, tz) {
  const today = todayLocal(tz);
  let end = parseDateParam(query.get('end')) ?? today;
  let start = parseDateParam(query.get('start')) ?? addDays(end, -6);
  if (start > end) [start, end] = [end, start];
  if (end > today) end = today;
  if (start > end) start = end;
  return { start, end };
}

// The daily chart is inline SVG, so its pixel box is computed here: the card
// interior across, and page height minus every fixed row down.
const chartWidth = () => CANVAS.w - 56 - 48; // page pad + card pad (24px sides)
function chartHeight(C) {
  const titleRow = Math.max(28, parseInt(C.cardTitleSize, 10) + 10); // card title + margin
  // pads, header, hero, bottom, footer, gaps, card pad+title
  return CANVAS.h - 44 - parseInt(C.headerH, 10) - 240 - 286 - 13 - 20 * 4 - 36 - titleRow;
}

export async function render({ query, ctx }) {
  const { C, tz, env, rootDir } = ctx;
  const dataDir = join(rootDir, 'data', 'wakatime');
  const { start, end } = resolveRange(query, tz);
  const dates = datesBetween(start, end);
  const periodDays = dates.length;
  const opts = { apiKey: env.WAKATIME_API_KEY, dataDir, tz };

  let agg = null, prev = null, error = null;
  try {
    agg = aggregate(dates, await loadDays(dates, opts));
  } catch (e) {
    error = e.message;
  }
  if (agg && !error) {
    // Previous period of equal length, ending the day before `start`.
    try {
      const prevDates = datesBetween(addDays(start, -periodDays), addDays(start, -1));
      const prevAgg = aggregate(prevDates, await loadDays(prevDates, opts));
      if (prevAgg.activeDays > 0) prev = prevAgg; // all-empty → treat as n/a
    } catch { /* prev unavailable (e.g. outside free-plan history) → n/a */ }
  }

  const css = pageCss(C);
  const footerLeft = 'Wakawaka · data from WakaTime API';
  const footerRight = `generated ${nowStamp(tz)}`;
  const subtitle = `${fmtRange(start, end)} · ${tz.replace('_', ' ')}`;

  if (error) {
    return renderShell({
      C, title: 'Wakawaka — Productivity Report', cssSlots: css, footerLeft, footerRight,
      body: pageHeader({ title, subtitle }) + '\n    \n    ' + errorCard(error, 'Couldn’t load WakaTime data'),
    });
  }

  const aiLines = agg.aiAdd + agg.aiDel;
  const humanLines = agg.humanAdd + agg.humanDel;
  const aiPct = aiLines + humanLines > 0 ? aiLines / (aiLines + humanLines) : 0;
  const totalCost = [...agg.modelCosts.values()].reduce((a, b) => a + b, 0);
  const totalTok = agg.inputTok + agg.cachedTok + agg.outputTok;
  const avgSecs = agg.activeDays > 0 ? agg.totalSeconds / agg.activeDays : 0;
  const avgPrompt = agg.promptEvents > 0 ? agg.promptChars / agg.promptEvents : 0;

  const prevCost = prev ? [...prev.modelCosts.values()].reduce((a, b) => a + b, 0) : null;
  const prevTok = prev ? prev.inputTok + prev.cachedTok + prev.outputTok : null;

  const top = (map, n = 6) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  const models = top(agg.modelCosts, 6).map(([name]) => [name, { lines: agg.modelLines.get(name) ?? 0, cost: agg.modelCosts.get(name) ?? 0 }]);
  const maxModelCost = models.length ? Math.max(...models.map(([, m]) => m.cost)) : 0;

  const costSub = top(agg.modelCosts, 3).map(([name, v]) => `${esc(name)} ${fmtMoney(v)}`).join(' · ');

  const badge = `<div class="h-badge"><b>${fmtTime(agg.totalSeconds)}</b> coding · <b>${agg.activeDays}</b> active day${agg.activeDays === 1 ? '' : 's'}</div>`;

  const body = pageHeader({ title, subtitle, badge }) + `
    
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
      <div id="daily-slot">${dailySvg(C, agg.days, chartWidth(), chartHeight(C))}</div>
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

  return renderShell({
    C, title: 'Wakawaka — Productivity Report', cssSlots: css, body, footerLeft, footerRight,
  });
}
