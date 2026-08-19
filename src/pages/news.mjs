// News report — story cards tiled onto one sheet.
// Data is posted by the agent (see docs/superpowers/specs/news-payload-sample.json)
// and recorded at data/news/<id>.json.
import { esc } from '../lib/format.mjs';

export const CARD_W = 640;

// Accept partial payloads: every optional field gets a safe default so a card
// never renders "undefined".
export function normalizeStory(raw = {}) {
  // Array checks, not just ?? — a payload may carry any JSON type in any field.
  const arr = (v) => (Array.isArray(v) ? v : []);
  const facts = arr(raw?.facts).map((f) => ({
    text: String(f?.text ?? ''),
    sources: arr(f?.sources).map((s) => ({
      name: String(s?.name ?? ''), date: String(s?.date ?? ''), url: String(s?.url ?? ''),
    })).filter((s) => s.name),
  })).filter((f) => f.text);
  const rank = raw?.rank;
  return {
    // Only a finite number is a usable rank badge.
    rank: typeof rank === 'number' && Number.isFinite(rank) ? rank : (rank ?? null),
    headline: String(raw?.headline ?? ''),
    category: String(raw?.category ?? ''),
    facts,
    expert: String(raw?.expert ?? ''),
    watch: String(raw?.watch ?? ''),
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

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderShell, pageHeader } from '../lib/shell.mjs';
import { errorCard } from '../lib/ui.mjs';
import { nowStamp } from '../lib/dates.mjs';

export const route = '/news';
export const title = 'News Report';
export const params = [
  { name: 'id', desc: 'record to render (POST creates one)', example: 'sample' },
  { name: 'cols', desc: 'column count, 1-4 (default 2)', example: '2' },
  { name: 'limit', desc: 'max stories to render', example: '4' },
  { name: 'theme', desc: 'theme override for this render', example: 'meridian' },
];

const GAP = 20;

// The error sheet is one card wide and this tall — a portrait card that reads
// as a card in a screenshot, rather than the content-height strip that
// `height: auto` would give a page holding only a header and one message.
const ERROR_PAGE_H = 520;

// Filenames only — no separators, no traversal, never empty.
// Dot runs go first so '../../etc/passwd' collapses to 'etcpasswd' rather than
// keeping leading dots; a lone '.' or '..' could otherwise name a directory.
export function sanitizeId(raw) {
  const id = String(raw ?? '')
    .replace(/\.+/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 100);   // bounded, so an absurd id can never reach open() as ENAMETOOLONG
  return id || `rec-${Date.now()}`;
}

export function saveRecord(newsDir, id, payload) {
  mkdirSync(newsDir, { recursive: true });
  const safe = sanitizeId(id);
  writeFileSync(join(newsDir, `${safe}.json`), JSON.stringify(payload, null, 2));
  return safe;
}

export function readRecord(newsDir, id) {
  const safe = sanitizeId(id);
  const file = join(newsDir, `${safe}.json`);
  // "not found" names the record because that helps the reader and carries no
  // path. Every other failure is reported without the message from fs/JSON,
  // which would embed the absolute path or a parser offset.
  if (!existsSync(file)) throw new Error(`News record not found: ${safe}`);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`Could not read the record "${safe}"`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Record "${safe}" is not readable JSON`);
  }
}

// Greedy balance: each story joins the currently shortest column, so a tall
// story does not strand a column. Cards keep their natural height.
export function layout(stories, cols) {
  // Round before clamping: a fractional count would make `new Array(n)` throw.
  // Unparseable input (NaN, '', 'abc') falls back to the default; a real but
  // out-of-range number (-1, 99, Infinity) clamps to the nearest legal count.
  const raw = Number(cols);
  const asked = Number.isNaN(raw) ? 2 : Math.round(raw) || 2;
  // Never reserve more columns than there are stories: a single story on a
  // 2-column sheet would leave an empty column's worth of dead space in the
  // screenshot. An empty record still gets one column so the page has width.
  const n = Math.min(Math.max(1, Math.min(4, asked)), Math.max(1, stories.length));
  const columns = Array.from({ length: n }, () => []);
  const heights = new Array(n).fill(0);
  for (const s of stories) {
    const i = heights.indexOf(Math.min(...heights));
    columns[i].push(s);
    heights[i] += (typeof s?.h === 'number' ? s.h : estimateHeight(s)) + GAP;
  }
  return { cols: n, canvasW: n * CARD_W + (n + 1) * GAP, columns };
}

const PAGE_CSS = (C, canvasW) => `
  .page { width: ${canvasW}px; height: auto; min-height: 0; padding: ${GAP}px; }
  .sheet { display: flex; gap: ${GAP}px; align-items: flex-start; }
  .col { display: flex; flex-direction: column; gap: ${GAP}px; flex: 1; min-width: 0; }
  .story { display: flex; flex-direction: column; gap: 10px; }
  .story-top { display: flex; align-items: center; gap: 8px; }
  .rank {
    display: inline-flex; align-items: center; justify-content: center;
    width: 22px; height: 22px; border-radius: 999px;
    background: ${C.ai}; color: ${C.onAccent}; font-size: 12px; font-weight: 700;
  }
  .chip {
    background: ${C.track}; color: ${C.inkSecondary}; border-radius: 999px;
    padding: 3px 10px; font-size: 11px; font-weight: 600;
    letter-spacing: .06em; text-transform: uppercase;
  }
  .story-headline { font-size: 19px; line-height: 1.3; font-weight: 700; letter-spacing: -0.01em; }
  .facts { list-style: none; display: flex; flex-direction: column; gap: 7px; }
  .facts li {
    font-size: 13px; line-height: 1.45; color: ${C.inkPrimary};
    padding-left: 14px; position: relative;
  }
  .facts li::before {
    content: ""; position: absolute; left: 0; top: 8px;
    width: 5px; height: 5px; border-radius: 50%; background: ${C.ai};
  }
  .cite { color: ${C.inkMuted}; font-size: 11px; font-family: ${C.fontMono}; white-space: nowrap; }
  .analysis { font-size: 12.5px; line-height: 1.45; color: ${C.inkSecondary}; }
  .alabel {
    display: block; font-size: 11px; font-weight: 700; letter-spacing: .06em;
    text-transform: uppercase; color: ${C.inkMuted}; margin-bottom: 3px;
  }`;

export async function render({ query, body, ctx }) {
  const { C, tz, rootDir } = ctx;
  const newsDir = join(rootDir, 'data', 'news');

  let payload = null, error = null;
  try {
    if (body) {
      // POST: record first, then render — a failed screenshot never loses data.
      let id;
      try {
        id = saveRecord(newsDir, body.id ?? body.edition, body);
      } catch {
        // fs errors embed the absolute path; never put one on the page.
        throw new Error('Could not save this record.');
      }
      payload = { ...body, id };
    } else {
      payload = readRecord(newsDir, query.get('id') ?? 'sample');
    }
  } catch (e) { error = e.message; }

  const footerLeft = 'Wakawaka · news report';
  const footerRight = `generated ${nowStamp(tz)}`;

  if (error) {
    // One card's worth of width, and a real height: `.error-card { flex: 1 }`
    // only centres inside a page that has one, and the sheet's `height: auto`
    // would otherwise collapse the card into an illegible strip.
    return renderShell({
      C, title, footerLeft, footerRight,
      css: `${PAGE_CSS(C, CARD_W + GAP * 2)}
  .page { height: ${ERROR_PAGE_H}px; }`,
      body: pageHeader({ title, subtitle: 'no record' }) + errorCard(error),
    });
  }

  // A record is only ever as trustworthy as whatever was posted, and a saved
  // record must stay renderable forever — so every field is treated as
  // untrusted here rather than assumed to have the documented shape.
  const rawLimit = Number(query.get('limit'));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : Infinity;
  const list = Array.isArray(payload.stories) ? payload.stories : [];
  const stories = list.slice(0, limit).map((s) => normalizeStory(s ?? {}));
  const { canvasW, columns } = layout(stories, query.get('cols') ?? 2);

  const sheet = `<div class="sheet">${columns.map((col) =>
    `<div class="col">${col.map((s) => storyCard(C, s)).join('')}</div>`).join('')}</div>`;

  const edition = typeof payload.edition === 'string' ? payload.edition : '';
  const pageTitle = typeof payload.title === 'string' && payload.title ? payload.title : title;
  const subtitle = [edition, `${stories.length} stories`]
    .filter(Boolean).join(' · ');

  return renderShell({
    C, title: pageTitle, css: PAGE_CSS(C, canvasW),
    body: pageHeader({ title: pageTitle, subtitle }) + sheet,
    footerLeft, footerRight,
  });
}
