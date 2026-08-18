# Wakawaka — WakaTime AI Productivity Dashboard

Single-viewport (1440×1080) productivity report rendered from WakaTime data:
AI-driven ring, coding time / AI cost / tokens / prompts KPIs, AI-vs-human
line additions by day with an aligned coding-hours strip, top projects,
languages, and AI model costs.

Zero dependencies — plain Node ≥ 18.

![Wakawaka dashboard — lumina theme](assets/screenshot.png)

<sub>Above: `lumina` theme. Below: `meridian`.</sub>

![Wakawaka dashboard — meridian theme](assets/screenshot-meridian.png)

## Run

```bash
node server.mjs
# → http://localhost:8787/?start=2026-08-05&end=2026-08-11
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

Each theme is one object in `THEMES` at the top of [server.mjs](server.mjs) —
colors, fonts, radii, and chart character (bar width, ring stroke, bar radius).
Series colors are validated for colorblind-safety and contrast against that
theme's own surface, so add a theme by copying an entry and re-validating.

## Data cache

Each day is stored as `data/YYYY-MM-DD.json` after first fetch. Past days are
served from cache; today is always refetched (still accumulating). Delete a
file to force a refetch.

## Hermes screenshot flow

The page is fully server-rendered (no client JS), so it is pixel-complete on
load — screenshot immediately after navigation:

1. Ensure the server is running (`node server.mjs`).
2. Open `http://localhost:8787/?start=<start>&end=<end>` in a headless browser
   with viewport **1440×1080**.
3. Screenshot the viewport (one image, no scrolling needed).
4. Send the PNG to Telegram.

Errors (missing key, API failure) render as a clean error card, so the
screenshot is always legible.

## License

[MIT](LICENSE)
