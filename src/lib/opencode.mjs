// OpenCode usage data source: CSV export parsing + month aggregation.
// The export is one row per API request:
//   date,time,datetime,model,input_tokens,output_tokens,cost_usd
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REQUIRED = ['date', 'time', 'model', 'input_tokens', 'output_tokens', 'cost_usd'];

// Split one CSV line, honouring double-quoted fields (which may contain commas).
function splitLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { quoted = false; }
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

// Columns are resolved by header name: export column order is not a stable
// contract across OpenCode versions, and a positional parser would silently
// mis-assign fields if it ever changed.
export function parseCsv(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) return { rows: [], skipped: 0 };

  const header = splitLine(lines[0]);
  const at = {};
  for (const name of REQUIRED) {
    const i = header.indexOf(name);
    if (i === -1) throw new Error(`CSV is missing the ${name} column`);
    at[name] = i;
  }

  const rows = [];
  let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const f = splitLine(lines[i]);
    const inputTok = Number(f[at.input_tokens]);
    const outputTok = Number(f[at.output_tokens]);
    const cost = Number(f[at.cost_usd]);
    const date = f[at.date];
    // One bad row must not poison the totals; count it so the page can say so.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Number.isFinite(inputTok) || !Number.isFinite(outputTok) || !Number.isFinite(cost)) {
      skipped++;
      continue;
    }
    rows.push({ date, time: f[at.time], model: f[at.model], inputTok, outputTok, cost });
  }
  return { rows, skipped };
}

import { addDays } from './dates.mjs';

export function aggregate(rows) {
  const agg = {
    cost: 0, inputTok: 0, outputTok: 0, requests: rows.length,
    activeDays: 0, firstDate: null, lastDate: null,
    days: [], models: new Map(), hours: new Array(24).fill(0), peakDay: null,
  };
  if (rows.length === 0) return agg;

  const byDate = new Map();
  for (const r of rows) {
    agg.cost += r.cost;
    agg.inputTok += r.inputTok;
    agg.outputTok += r.outputTok;

    const d = byDate.get(r.date) ?? { date: r.date, cost: 0, requests: 0, inputTok: 0, outputTok: 0 };
    d.cost += r.cost; d.requests++; d.inputTok += r.inputTok; d.outputTok += r.outputTok;
    byDate.set(r.date, d);

    const m = agg.models.get(r.model) ?? { cost: 0, requests: 0, inputTok: 0, outputTok: 0 };
    m.cost += r.cost; m.requests++; m.inputTok += r.inputTok; m.outputTok += r.outputTok;
    agg.models.set(r.model, m);

    // "09:15" → 9. A row whose time is unreadable still counts in the totals,
    // so it is left out of the histogram rather than bucketed at a wrong hour.
    const h = Number(String(r.time).slice(0, 2));
    if (Number.isInteger(h) && h >= 0 && h < 24) agg.hours[h]++;
  }

  const present = [...byDate.keys()].sort();
  agg.activeDays = present.length;
  agg.firstDate = present[0];
  agg.lastDate = present[present.length - 1];

  // Gap-fill so an idle day renders as a gap instead of collapsing the axis.
  for (let d = agg.firstDate; d <= agg.lastDate; d = addDays(d, 1)) {
    agg.days.push(byDate.get(d) ?? { date: d, cost: 0, requests: 0, inputTok: 0, outputTok: 0 });
  }

  for (const d of agg.days) {
    if (!agg.peakDay || d.cost > agg.peakDay.cost) agg.peakDay = d;
  }
  return agg;
}
