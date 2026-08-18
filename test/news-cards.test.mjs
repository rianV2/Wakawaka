// test/news-cards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import meridian from '../src/themes/meridian.mjs';
import lumina from '../src/themes/lumina.mjs';
import { normalizeStory, storyCard, estimateHeight, CARD_W } from '../src/pages/news.mjs';

const SAMPLE = JSON.parse(
  readFileSync('docs/superpowers/specs/news-payload-sample.json', 'utf8'));
const STORY = SAMPLE.stories[0];

test('normalizeStory keeps real fields and defaults the missing ones', () => {
  const s = normalizeStory(STORY);
  assert.equal(s.rank, 5);
  assert.equal(s.category, 'Indonesia Finance');
  assert.equal(s.facts.length, 4);
  assert.equal(s.facts[1].sources.length, 2, 'a fact may cite several outlets');
  assert.ok(s.expert.length > 0 && s.watch.length > 0);

  const bare = normalizeStory({ headline: 'Only a headline' });
  assert.deepEqual(bare.facts, []);
  assert.equal(bare.expert, '');
  assert.equal(bare.watch, '');
  assert.equal(bare.category, '');
});

test('a card renders every section of the real story', () => {
  const html = storyCard(meridian, normalizeStory(STORY));
  assert.ok(html.includes('IHSG Jumps to 6,401'), 'headline');
  assert.ok(html.includes('Indonesia Finance'), 'category');
  assert.ok(html.includes('6,401 level'), 'fact text');
  assert.ok(html.includes('Kompas.com'), 'source name');
  assert.ok(html.includes('14 Aug'), 'source date');
  assert.ok(html.includes('MSCI review'), 'expert take');
  assert.ok(html.includes('RAPBN 2027'), 'what to watch');
  assert.ok(html.includes('#5') || html.includes('5'), 'rank');
});

test('cards render citations, not raw URLs', () => {
  const html = storyCard(meridian, normalizeStory(STORY));
  assert.ok(!html.includes('https://www.kompas.com'),
    'full URLs waste lines and are not clickable in a screenshot');
});

test('optional sections are omitted, not rendered empty', () => {
  const html = storyCard(lumina, normalizeStory({ headline: 'Bare', facts: [] }));
  assert.ok(!html.includes('Expert take'));
  assert.ok(!html.includes('What to watch'));
  assert.ok(html.includes('Bare'));
});

test('cards escape untrusted payload text', () => {
  const html = storyCard(lumina, normalizeStory({
    headline: '<img src=x onerror=alert(1)>',
    facts: [{ text: '<script>bad()</script>', sources: [{ name: '<b>', date: 'x' }] }],
  }));
  assert.ok(!html.includes('<script>'));
  // Escaping '<' makes the payload inert — it can never parse as a tag, so an
  // attribute-looking substring like "onerror=" surviving as plain text is
  // not exploitable. Assert on the actual safety property instead: no live
  // tag was produced, and the payload is present but escaped.
  assert.ok(!html.includes('<img'), 'no live tag was produced');
  assert.ok(html.includes('&lt;img'), 'the payload is present but escaped');
  assert.ok(html.includes('&lt;'));
});

test('legitimate text with "=" survives escaping unmangled', () => {
  const html = storyCard(lumina, normalizeStory({
    headline: 'BI Rate = 5.75%',
  }));
  assert.ok(html.includes('BI Rate = 5.75%'), 'literal "=" in real copy must not be mangled');
});

test('cards use theme tokens, never hardcoded color', () => {
  const html = storyCard(meridian, normalizeStory(STORY));
  assert.ok(html.includes(meridian.surface) || html.includes('class="card'),
    'card chrome comes from the theme or shared card class');
  assert.ok(!/#[0-9a-fA-F]{6}/.test(html.replace(new RegExp(Object.values(meridian)
    .filter((v) => typeof v === 'string' && v.startsWith('#'))
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), '')),
    'every hex in the output must come from the theme');
});

test('estimateHeight grows with content and is stable', () => {
  const big = estimateHeight(normalizeStory(STORY));
  const small = estimateHeight(normalizeStory({ headline: 'Short' }));
  assert.ok(big > small, 'a four-fact story is taller than a bare headline');
  assert.equal(big, estimateHeight(normalizeStory(STORY)), 'deterministic');
  assert.equal(CARD_W, 640);
});

test('estimateHeight tolerates partial and empty input', () => {
  // layout() may call this before normalization; it must never throw.
  assert.ok(estimateHeight({}) > 0);
  assert.ok(estimateHeight() > 0);
  assert.ok(estimateHeight({ headline: 'x', facts: [{}] }) > 0);
});
