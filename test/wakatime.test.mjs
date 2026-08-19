// test/wakatime.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate } from '../src/lib/wakatime.mjs';

const day = (date, secs, ai, human, extra = {}) => [date, {
  range: { date },
  grand_total: {
    total_seconds: secs, ai_additions: ai, human_additions: human,
    ai_input_tokens: 100, ai_cached_input_tokens: 900, ai_output_tokens: 10,
    ai_prompt_events_total: 3, ai_prompt_length_sum: 300, ai_sessions: 1,
    ai_model_costs: { Opus: 1.5 }, ai_model_line_changes: { Opus: ai },
    ...extra,
  },
  projects: [{ name: 'wakawaka', total_seconds: secs }],
  languages: [{ name: 'JavaScript', total_seconds: secs }],
}];

test('aggregate sums metrics across days', () => {
  const dates = ['2026-08-10', '2026-08-11'];
  const byDate = new Map([day('2026-08-10', 3600, 100, 5), day('2026-08-11', 7200, 200, 1)]);
  const agg = aggregate(dates, byDate);
  assert.equal(agg.totalSeconds, 10800);
  assert.equal(agg.aiAdd, 300);
  assert.equal(agg.humanAdd, 6);
  assert.equal(agg.activeDays, 2);
  assert.equal(agg.cachedTok, 1800);
  assert.equal(agg.modelCosts.get('Opus'), 3);
  assert.equal(agg.projects.get('wakawaka'), 10800);
});

test('aggregate marks missing days and picks the best day', () => {
  const dates = ['2026-08-10', '2026-08-11'];
  const byDate = new Map([day('2026-08-11', 7200, 200, 1)]);
  const agg = aggregate(dates, byDate);
  assert.equal(agg.days.length, 2);
  assert.equal(agg.days[0].noData, true);
  assert.equal(agg.days[1].noData, false);
  assert.equal(agg.activeDays, 1);
  assert.equal(agg.bestDay.date, '2026-08-11');
});

test('aggregate of an empty range is all zeroes, not NaN', () => {
  const agg = aggregate([], new Map());
  assert.equal(agg.totalSeconds, 0);
  assert.equal(agg.activeDays, 0);
  assert.equal(agg.bestDay, null);
});
