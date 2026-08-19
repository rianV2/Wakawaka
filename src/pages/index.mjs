// Page registry. Adding a feature = one file + one line here.
import * as wakatime from './wakatime.mjs';
import * as news from './news.mjs';
import * as opencode from './opencode.mjs';

export const PAGES = [wakatime, news, opencode];

export const findPage = (pathname) => PAGES.find((p) => p.route === pathname);
