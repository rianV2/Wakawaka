// News report — story cards tiled onto one sheet.
// Data is posted by the agent (see docs/superpowers/specs/news-payload-sample.json)
// and recorded at data/news/<id>.json.
import { esc } from '../lib/format.mjs';

export const CARD_W = 640;

// Accept partial payloads: every optional field gets a safe default so a card
// never renders "undefined".
export function normalizeStory(raw = {}) {
  const facts = (raw.facts ?? []).map((f) => ({
    text: String(f?.text ?? ''),
    sources: (f?.sources ?? []).map((s) => ({
      name: String(s?.name ?? ''), date: String(s?.date ?? ''), url: String(s?.url ?? ''),
    })).filter((s) => s.name),
  })).filter((f) => f.text);
  return {
    rank: raw.rank ?? null,
    headline: String(raw.headline ?? ''),
    category: String(raw.category ?? ''),
    facts,
    expert: String(raw.expert ?? ''),
    watch: String(raw.watch ?? ''),
  };
}

// Citations render compactly — full URLs cost lines and are not clickable in a
// screenshot. The URLs stay in the saved JSON record.
const citation = (sources) => sources.length
  ? `<span class="cite">${sources.map((s) =>
      esc(s.date ? `${s.name} · ${s.date}` : s.name)).join(' · ')}</span>`
  : '';

export function storyCard(C, story) {
  const s = story;
  const rank = s.rank != null ? `<span class="rank">${esc(String(s.rank))}</span>` : '';
  const cat = s.category ? `<span class="chip">${esc(s.category)}</span>` : '';
  const facts = s.facts.length ? `<ul class="facts">${s.facts.map((f) =>
    `<li>${esc(f.text)} ${citation(f.sources)}</li>`).join('')}</ul>` : '';
  const expert = s.expert
    ? `<div class="analysis"><span class="alabel">Expert take</span>${esc(s.expert)}</div>` : '';
  const watch = s.watch
    ? `<div class="analysis"><span class="alabel">What to watch</span>${esc(s.watch)}</div>` : '';
  return `<article class="card story">
    <div class="story-top">${rank}${cat}</div>
    <h2 class="story-headline">${esc(s.headline)}</h2>
    ${facts}${expert}${watch}
  </article>`;
}

// Rough height in px, used only to balance columns — the browser does the real
// layout. Tuned to 13px text at 640px wide (~93 chars/line).
export function estimateHeight(story = {}) {
  const CPL = 93, LINE = 19;
  const lines = (text, cpl = CPL) => Math.max(1, Math.ceil(String(text ?? '').length / cpl));
  let h = 24 + 28;                                   // padding + top row
  h += lines(story.headline, 52) * 26;               // headline is larger
  for (const f of story.facts ?? []) {
    h += lines(f?.text) * LINE + (f?.sources?.length ? LINE : 0) + 6;
  }
  if (story.expert) h += 18 + lines(story.expert) * LINE + 10;
  if (story.watch) h += 18 + lines(story.watch) * LINE + 10;
  return h + 24;
}
