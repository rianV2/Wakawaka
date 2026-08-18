// WakaTime data source: fetch + per-day JSON cache + aggregation.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { todayLocal } from './dates.mjs';

async function fetchSummaries(apiKey, start, end) {
  if (!apiKey) throw new Error('WAKATIME_API_KEY missing from .env');
  const url = `https://api.wakatime.com/api/v1/users/current/summaries?start=${start}&end=${end}`;
  const res = await fetch(url, {
    headers: { Authorization: 'Basic ' + Buffer.from(apiKey + ':').toString('base64') },
  });
  if (!res.ok) throw new Error(`WakaTime API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).data ?? [];
}

// Cache hit for every day except today, which is still accumulating.
export async function loadDays(dates, { apiKey, dataDir, tz }) {
  mkdirSync(dataDir, { recursive: true });
  const today = todayLocal(tz);
  const byDate = new Map();
  const missing = [];
  for (const d of dates) {
    const file = join(dataDir, `${d}.json`);
    if (d !== today && existsSync(file)) {
      try { byDate.set(d, JSON.parse(readFileSync(file, 'utf8'))); continue; } catch { /* refetch */ }
    }
    missing.push(d);
  }
  if (missing.length) {
    const fetched = await fetchSummaries(apiKey, missing[0], missing[missing.length - 1]);
    for (const day of fetched) {
      const d = day?.range?.date;
      if (!d || !dates.includes(d)) continue;
      byDate.set(d, day);
      writeFileSync(join(dataDir, `${d}.json`), JSON.stringify(day));
    }
  }
  return byDate;
}

function mergeNamed(target, list, field = 'total_seconds') {
  for (const item of list ?? []) {
    target.set(item.name, (target.get(item.name) ?? 0) + (item[field] ?? 0));
  }
}

export function aggregate(dates, byDate) {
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
      date: d, seconds: secs,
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
