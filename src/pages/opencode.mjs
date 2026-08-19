// OpenCode monthly usage report.
// Renders the fixed 1440×1080 dashboard for one month of the OpenCode CSV
// export: headline tiles, a daily cost chart, and model/hour/day breakdowns.
import { join } from 'node:path';
import { fmtDayLabel, nowStamp } from '../lib/dates.mjs';
import { esc, compact, fmtMoney } from '../lib/format.mjs';
import { loadMonth, aggregate } from '../lib/opencode.mjs';
import { dailyCostSvg } from '../lib/charts.mjs';
import { renderShell, pageHeader } from '../lib/shell.mjs';
import { tile, listCard, segBar, dot, errorCard, CANVAS } from '../lib/ui.mjs';

export const route = '/opencode';
export const title = 'OpenCode Usage';
export const params = [
  { name: 'month', desc: 'month to render (YYYY-MM), defaults to the newest export', example: '2026-08' },
  { name: 'theme', desc: 'theme override for this render', example: 'meridian' },
];

const pageCss = (C) => ({
  afterHeader: `
  .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; height: 240px; flex: none; }`,
  beforeCardTitle: `
  .cost-card { flex: 1; min-height: 0; display: flex; flex-direction: column; }`,
  afterCardTitleRow: `  .chart-legend { display: flex; gap: 16px; font-size: 13px; color: ${C.inkSecondary}; }
  .chart-legend span { display: inline-flex; align-items: center; gap: 4px; }
  /* Dashed rule matching the chart's mean line, so the legend names it. */
  .legend-mean::before { content: ''; width: 14px; border-top: 1px dashed ${C.inkMuted}; }
  #cost-slot { flex: 1; min-height: 0; }

  .bottom { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; height: 286px; flex: none; }
  .mtable { width: 100%; border-collapse: collapse; font-size: 13px; }
  .mtable th { text-align: left; font-size: 11px; font-weight: 600; color: ${C.inkMuted};
    text-transform: uppercase; letter-spacing: .06em; padding: 6px 0; border-bottom: 1px solid ${C.border}; }
  .mtable td { padding: 7px 0; border-bottom: 1px solid ${C.grid}; }
  .mtable td.num { text-align: right; font-family: ${C.fontMono}; font-weight: 500; font-size: 12px; color: ${C.inkSecondary}; }
  .mtable tr:last-child td { border-bottom: none; }
  .hours { display: flex; align-items: flex-end; gap: 2px; height: 150px; margin-top: 10px; }
  .hour-bar { flex: 1; background: ${C.ai}; border-radius: 2px 2px 0 0; min-height: 1px; }
  .hour-axis { display: flex; justify-content: space-between; font-size: 11px; color: ${C.inkMuted}; margin-top: 6px; }`,
});

const chartWidth = () => CANVAS.w - 56 - 48;
function chartHeight(C) {
  const titleRow = Math.max(28, parseInt(C.cardTitleSize, 10) + 10);
  return CANVAS.h - 44 - parseInt(C.headerH, 10) - 240 - 286 - 13 - 20 * 4 - 36 - titleRow;
}

// "2026-08" → "August 2026"
function monthLabel(month) {
  const [y, m] = month.split('-');
  return new Date(Date.UTC(Number(y), Number(m) - 1, 1))
    .toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export async function render({ query, ctx }) {
  const { C, tz, rootDir } = ctx;
  const dataDir = join(rootDir, 'data', 'opencode');
  const monthParam = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('month') ?? '') ? query.get('month') : null;

  const css = pageCss(C);
  const footerLeft = 'Wakawaka · data from OpenCode usage export';
  const footerRight = `generated ${nowStamp(tz)}`;

  let loaded = null, error = null;
  try {
    loaded = loadMonth(dataDir, monthParam);
  } catch (e) {
    error = e.message;
  }

  if (error) {
    return renderShell({
      C, title: 'Wakawaka — OpenCode Usage', cssSlots: css, footerLeft, footerRight,
      body: pageHeader({ title, subtitle: monthParam ? monthLabel(monthParam) : 'no data' })
        + '\n    \n    ' + errorCard(error, 'Couldn’t load OpenCode usage'),
    });
  }

  const agg = aggregate(loaded.rows);
  const label = monthLabel(loaded.month);
  const subtitle = `${label} · ${agg.firstDate ? `${fmtDayLabel(agg.firstDate)} – ${fmtDayLabel(agg.lastDate)}` : 'no rows'}`;

  if (agg.requests === 0) {
    return renderShell({
      C, title: 'Wakawaka — OpenCode Usage', cssSlots: css, footerLeft, footerRight,
      body: pageHeader({ title, subtitle })
        + '\n    \n    ' + errorCard(`No requests recorded for ${label}.`, 'Couldn’t load OpenCode usage'),
    });
  }

  const totalTok = agg.inputTok + agg.outputTok;
  const costPerDay = agg.activeDays > 0 ? agg.cost / agg.activeDays : 0;
  const costPerReq = agg.requests > 0 ? agg.cost / agg.requests : 0;
  const reqPerDay = agg.activeDays > 0 ? agg.requests / agg.activeDays : 0;
  const meanIn = agg.requests > 0 ? agg.inputTok / agg.requests : 0;
  const meanOut = agg.requests > 0 ? agg.outputTok / agg.requests : 0;
  // Output can be zero in a degenerate month; show "—" rather than Infinity.
  const ratio = agg.outputTok > 0 ? agg.inputTok / agg.outputTok : null;

  const models = [...agg.models.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 6);
  const heaviest = [...agg.days].filter((d) => d.cost > 0)
    .sort((a, b) => b.cost - a.cost).slice(0, 5);
  const maxHour = Math.max(...agg.hours, 1);

  const badge = `<div class="h-badge"><b>${fmtMoney(agg.cost)}</b> · <b>${agg.requests.toLocaleString('en-US')}</b> requests · <b>${agg.activeDays}</b> active day${agg.activeDays === 1 ? '' : 's'}</div>`;

  // Discloses both dropped rows (unreadable lines within a parsed file) and
  // dropped files (a whole CSV that failed to parse) — the latter loses more
  // data than the former, so it must not be silently swallowed.
  const skippedNote = (loaded.skipped > 0 || loaded.skippedFiles > 0)
    ? ` · ${loaded.skipped > 0 ? `${loaded.skipped} unreadable row${loaded.skipped === 1 ? '' : 's'} skipped` : ''}${loaded.skipped > 0 && loaded.skippedFiles > 0 ? ' · ' : ''}${loaded.skippedFiles > 0 ? `${loaded.skippedFiles} unreadable file${loaded.skippedFiles === 1 ? '' : 's'} skipped` : ''}`
    : '';

  const body = pageHeader({ title, subtitle, badge }) + `

    <section class="tiles">
      ${tile('Total cost', fmtMoney(agg.cost),
        `avg ${fmtMoney(costPerDay)}/active day${agg.peakDay ? ` · peak ${fmtDayLabel(agg.peakDay.date)} ${fmtMoney(agg.peakDay.cost)}` : ''}`)}
      ${tile('Requests', agg.requests.toLocaleString('en-US'),
        `avg ${Math.round(reqPerDay)}/day · ${fmtMoney(costPerReq)} each`)}
      ${tile('Tokens', compact(totalTok),
        segBar([
          { v: agg.inputTok, color: C.tokenMid },
          { v: agg.outputTok, color: C.tokenLight },
        ]) + `<div class="seg-legend">${dot(C.tokenMid)}input ${compact(agg.inputTok)} ${dot(C.tokenLight)}output ${compact(agg.outputTok)}</div>`)}
      ${tile('Input : output', ratio === null ? '—' : `${ratio.toFixed(1)}:1`,
        `avg ${compact(meanIn)} in / ${compact(meanOut)} out per request`)}
    </section>

    <section class="card cost-card">
      <div class="card-title-row">
        <div class="card-title">Cost per day</div>
        <div class="chart-legend">
          <span>${dot(C.ai)}cost</span>
          <span class="legend-mean">avg per active day</span>
        </div>
      </div>
      <div id="cost-slot">${dailyCostSvg(C, agg.days, chartWidth(), chartHeight(C))}</div>
    </section>

    <section class="bottom">
      <div class="card list-card">
        <div class="card-title">Models</div>
        <table class="mtable">
          <tr><th>Model</th><th class="num" style="text-align:right">Reqs</th><th class="num" style="text-align:right">Cost</th><th class="num" style="text-align:right">Share</th></tr>
          ${models.map(([name, m]) => `
          <tr>
            <td>${esc(name)}</td>
            <td class="num">${m.requests.toLocaleString('en-US')}</td>
            <td class="num">${fmtMoney(m.cost)}</td>
            <td class="num">${agg.cost > 0 ? ((m.cost / agg.cost) * 100).toFixed(1) : '0.0'}%</td>
          </tr>`).join('')}
        </table>
      </div>
      <div class="card list-card">
        <div class="card-title">Requests by hour</div>
        <div class="hours">
          ${agg.hours.map((n) => `<div class="hour-bar" style="height:${(n / maxHour) * 100}%"></div>`).join('')}
        </div>
        <div class="hour-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
      </div>
      ${listCard('Heaviest days', heaviest.map((d) => [fmtDayLabel(d.date), d.cost]), (v) => fmtMoney(v))}
    </section>`;

  return renderShell({
    C, title: 'Wakawaka — OpenCode Usage', cssSlots: css, body,
    footerLeft: footerLeft + skippedNote, footerRight,
  });
}
