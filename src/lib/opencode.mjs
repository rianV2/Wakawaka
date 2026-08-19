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
