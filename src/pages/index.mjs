// Page registry. Adding a feature = one file + one line here.
import * as wakatime from './wakatime.mjs';

export const PAGES = [wakatime];

export const findPage = (pathname) => PAGES.find((p) => p.route === pathname);
