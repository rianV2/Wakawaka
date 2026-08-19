# Wakawaka — AI Productivity Dashboards

Single-viewport (1440×1080) reports, server-rendered as one screenshot each:

- **[`/wakatime`](#run)** — productivity from WakaTime data: AI-driven ring,
  coding time / AI cost / tokens / prompts KPIs, AI-vs-human line additions by
  day with an aligned coding-hours strip, top projects, languages, and model costs.
- **[`/opencode`](#opencode-usage-report)** — a month of OpenCode API spend from a
  CSV export: cost, tokens, requests, input:output ratio, cost per day, models,
  and activity by hour.
- **[`/news`](#news-report)** — posted story payloads rendered as tiled cards.

Zero dependencies — plain Node ≥ 18.

![Wakawaka dashboard — lumina theme](assets/screenshot.png)

<sub>Above: `lumina` theme. Below: `meridian`.</sub>

![Wakawaka dashboard — meridian theme](assets/screenshot-meridian.png)

## Run

```bash
node server.mjs
# → http://localhost:8787/wakatime?start=2026-08-05&end=2026-08-11
```

- `start` / `end` — dates or datetimes (`YYYY-MM-DD[Thh:mm]`, datetimes truncate
  to dates; WakaTime summaries are per-day). Defaults: last 7 days, timezone
  Asia/Jakarta. Free-plan API history is limited to ~2 weeks.
- `theme` — overrides `THEME` from `.env` for one request (see below).
- Needs `WAKATIME_API_KEY` in `.env`.

## Themes

Set `THEME=` in `.env`, or append `?theme=` to the URL for a one-off render.
Unknown values fall back to `lumina`.

| Theme | Look |
|---|---|
| `lumina` (default) | Geist + JetBrains Mono. Bright blue series on white cards over a soft grey page, soft ambient shadows, rose human series. |
| `meridian` | IBM Plex Sans + Plex Mono. Deep navy series on tonal grey cards over a white page, no shadows or borders, wide slab columns with a grey human plinth, 40px display heading. |

Each theme is one object in [src/themes/](src/themes/) — colors, fonts,
radii, and chart character (bar width, ring stroke, bar radius). Series
colors are validated for colorblind-safety and contrast against that theme's
own surface, so add a theme by copying an entry and re-validating.

## Data cache

Each day is stored as `data/wakatime/YYYY-MM-DD.json` after first fetch. Past
days are served from cache; today is always refetched (still accumulating).
Delete a file to force a refetch.

`data/opencode/` is not a cache — nothing fetches it. Drop CSV exports there
yourself and the report reads whatever is present.

## Routes

Every feature has a named route, and all of them take `?theme=`:

| Route | What it renders |
|---|---|
| `/wakatime` | the productivity dashboard (`?start=`, `?end=`) |
| `/opencode` | a month of OpenCode API usage (`?month=`) |
| `/news` | a saved news record (`?id=`, `?cols=`, `?limit=`) |
| `/routes` | plain-text index of every route and its parameters |

`/` redirects to `/wakatime`, so old bookmarks keep working.

## Structure

    server.mjs           router — resolves the theme, dispatches to a page
    src/themes/          token bags (lumina, meridian) + registry
    src/lib/             dates, formatting, charts, page shell, UI kit
    src/pages/           one file per feature: wakatime.mjs, news.mjs, opencode.mjs
    data/wakatime/       per-day WakaTime cache
    data/news/           posted news records
    data/opencode/       OpenCode usage CSV exports

Adding a feature: create `src/pages/<name>.mjs` exporting `route`, `params`,
and `render({ query, body, ctx })`, then register it in `src/pages/index.mjs`.
`ctx` is `{ C, tz, env, rootDir }` — `C` is the resolved theme, so a new page
supports every theme for free.

## News report

Post a payload; the server saves it to `data/news/<id>.json` and renders it
as tiled story cards, two columns by default:

```bash
curl -X POST http://localhost:8787/news \
  -H 'content-type: application/json' \
  --data-binary @test/fixtures/news-sample.json
```

![Wakawaka news report — meridian theme, four stories](assets/screenshot-news.png)

Re-render a saved record: `GET /news?id=<id>` (also takes `?theme=`).
`?cols=` sets the column count (1-4, default 2); `?limit=` caps how many
stories render. The record id comes from the payload's `id` field, falling
back to `edition` if `id` is absent. The payload shape — `title`, `edition`,
and a `stories` array of `rank` / `headline` / `category` / `facts` (each
with cited `sources`) / `expert` / `watch` — is documented by
[`test/fixtures/news-sample.json`](test/fixtures/news-sample.json) itself.

## OpenCode usage report

Renders a month of OpenCode API usage from a CSV export dropped into
`data/opencode/`. No API key needed — it reads the file, nothing else.

    node server.mjs
    # → http://localhost:8787/opencode?month=2026-08

- `month` — `YYYY-MM`; defaults to the newest month present across all exports.
  An out-of-range value (`2026-13`) falls back to that default.
- `theme` — theme override for one render.

The page shows four headline tiles — total cost, requests, tokens (input vs
output), and the input:output ratio — then cost per day as bars with a dashed
mean line, and finally models by spend, requests by hour, and the heaviest days.

The **input:output ratio** is the tile worth watching. Long contexts get resent
on every turn, so input tokens routinely outweigh output by two orders of
magnitude, and that ratio is usually what explains the bill.

### Export format

One row per request, with the columns
`date,time,datetime,model,input_tokens,output_tokens,cost_usd`:

    date,time,datetime,model,input_tokens,output_tokens,cost_usd
    2026-08-18,19:58,2026-08-18 19:58,glm-5.2,152249,89,0.0403

Columns are matched **by name**, so their order may change between OpenCode
versions without breaking the parser. Rows are bucketed into months by their own
`date` value, not by filename, so an export spanning a month boundary still
lands correctly — and several exports covering the same month are merged.

A row whose numbers are missing or unparseable is skipped rather than counted as
zero, and a file that cannot be parsed at all is skipped whole. Both counts are
disclosed in the page footer, so a total is never quietly wrong.

## Tests

    make test     # node --test test/*.test.mjs

## Hermes screenshot flow

The page is fully server-rendered (no client JS), so it is pixel-complete on
load — screenshot immediately after navigation:

1. Ensure the server is running (`node server.mjs`).
2. Open `http://localhost:8787/wakatime?start=<start>&end=<end>` in a headless browser
   with viewport **1440×1080**.
3. Screenshot the viewport (one image, no scrolling needed).
4. Send the PNG to Telegram.

Errors (missing key, API failure) render as a clean error card, so the
screenshot is always legible.

## License

[MIT](LICENSE)
