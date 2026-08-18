// test/themes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, DEFAULT_THEME, resolveTheme, themeNames } from '../src/themes/index.mjs';

const REQUIRED = ['name','fontBody','fontMono','fontUrl','radiusCard','cardShadow',
  'titleSize','titleTracking','cardTitleSize','headerH','barRadius','pagePlane','surface',
  'inkPrimary','inkSecondary','inkMuted','grid','baseline','border','ai','onAccent','human','ringTrack',
  'tokenDark','tokenMid','tokenLight','track','badgeBg','good','bad','ringStroke',
  'barWidthMax','listTitleSize','listTitleCaps','listTitleTracking','listTitleColor','rowBarH'];

test('both themes are registered', () => {
  assert.deepEqual(themeNames().sort(), ['lumina', 'meridian']);
});

test('every theme defines every required token', () => {
  for (const [name, t] of Object.entries(THEMES)) {
    for (const key of REQUIRED) {
      assert.ok(t[key] !== undefined, `${name} is missing token ${key}`);
    }
  }
});

test('resolution order: request wins, then env, then default', () => {
  assert.equal(resolveTheme('meridian', 'lumina').name, 'Meridian');
  assert.equal(resolveTheme(null, 'meridian').name, 'Meridian');
  assert.equal(resolveTheme('nope', 'nope').name, THEMES[DEFAULT_THEME].name);
  assert.equal(resolveTheme(undefined, undefined).name, 'Lumina');
});

test('theme lookup is case and whitespace tolerant', () => {
  assert.equal(resolveTheme('  MERIDIAN ', null).name, 'Meridian');
});
