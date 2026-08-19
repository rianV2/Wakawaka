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
    // Fields are already .trim()ed by splitLine, so an empty string here means
    // an empty (or whitespace-only) cell. Number('') is 0, not NaN, so that
    // must be checked explicitly — otherwise a blank cell is miscounted as a
    // genuine $0.00 request instead of being skipped.
    const rawIn = f[at.input_tokens];
    const rawOut = f[at.output_tokens];
    const rawCost = f[at.cost_usd];
    const inputTok = Number(rawIn);
    const outputTok = Number(rawOut);
    const cost = Number(rawCost);
    const date = f[at.date];
    // One bad row must not poison the totals; count it so the page can say so.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
        || rawIn === '' || rawOut === '' || rawCost === ''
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

// Reads every CSV in `dataDir` and returns the rows for one month. Selection is
// by the rows' own `date` column, never the filename, so an export that spans a
// month boundary or is named oddly still lands in the right bucket.
export function loadMonth(dataDir, month) {
  let names = [];
  try {
    names = readdirSync(dataDir).filter((n) => n.toLowerCase().endsWith('.csv')).sort();
  } catch (e) {
    if (e.code === 'ENOENT') {
      throw new Error(`No OpenCode exports found in ${dataDir}`);
    }
    throw new Error(`Cannot read ${dataDir}: ${e.code}`);
  }
  if (names.length === 0) throw new Error(`No OpenCode exports found in ${dataDir}`);

  const byMonth = new Map();
  const filesFor = new Map();
  let skipped = 0;
  let skippedFiles = 0;
  for (const name of names) {
    let parsed;
    try {
      parsed = parseCsv(readFileSync(join(dataDir, name), 'utf8'));
    } catch {
      skippedFiles++;
      continue; // a malformed export must not hide the readable ones
    }
    skipped += parsed.skipped;
    for (const r of parsed.rows) {
      const m = r.date.slice(0, 7);
      if (!byMonth.has(m)) { byMonth.set(m, []); filesFor.set(m, new Set()); }
      byMonth.get(m).push(r);
      filesFor.get(m).add(name);
    }
  }

  const available = [...byMonth.keys()].sort();
  if (available.length === 0) throw new Error(`No usable rows in ${dataDir}`);

  const chosen = month ?? available[available.length - 1];
  if (!byMonth.has(chosen)) {
    const recent = available.slice(-6);
    const msg = recent.length < available.length ? `${recent.join(', ')} (+${available.length - recent.length} earlier)` : recent.join(', ');
    throw new Error(`No usage for ${chosen}. Available: ${msg}`);
  }
  return {
    month: chosen,
    rows: byMonth.get(chosen),
    skipped,
    skippedFiles,
    files: [...filesFor.get(chosen)],
  };
}
