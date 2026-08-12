# Wakawaka — WakaTime AI Productivity Dashboard

Single-viewport (1440×1080) productivity report rendered from WakaTime data:
AI-driven ring, coding time / AI cost / tokens / prompts KPIs, AI-vs-human
line additions by day with an aligned coding-hours strip, top projects,
languages, and AI model costs.

Zero dependencies — plain Node ≥ 18.

![Wakawaka dashboard](assets/screenshot.png)

## Run

```bash
node server.mjs
# → http://localhost:8787/?start=2026-08-05&end=2026-08-11
```

- `start` / `end` — dates or datetimes (`YYYY-MM-DD[Thh:mm]`, datetimes truncate
  to dates; WakaTime summaries are per-day). Defaults: last 7 days, timezone
  Asia/Jakarta. Free-plan API history is limited to ~2 weeks.
- Needs `WAKATIME_API_KEY` in `.env`.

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
