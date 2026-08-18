// src/themes/index.mjs
// Theme registry. A theme is a flat token bag: colors, fonts, radii, and chart
// character. No hex literal exists anywhere outside this directory.
//
// To add a theme: copy a theme file, change tokens, register it below, then
// validate its series colors for contrast + colorblind safety against its own
// surface before shipping.
import lumina from './lumina.mjs';
import meridian from './meridian.mjs';

export const THEMES = { lumina, meridian };
export const DEFAULT_THEME = 'lumina';

const norm = (v) => String(v ?? '').trim().toLowerCase();

// Resolution order: explicit request (?theme=) → env default → built-in.
export function resolveTheme(requested, envDefault) {
  return THEMES[norm(requested)] ?? THEMES[norm(envDefault)] ?? THEMES[DEFAULT_THEME];
}

export const themeNames = () => Object.keys(THEMES);
