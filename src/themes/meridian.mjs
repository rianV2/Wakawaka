// Meridian — deep navy series on tonal grey cards over a white page.
// Source: ref/stitch_dark_blue/DESIGN.md
// Depth is tonal: no shadows, no card borders. The guide's #1e40af sits
// just under the validator's lightness band as a bar fill, so the series
// step is #2249c4 (same hue, passes every contrast/CVD gate).
export default {
    name: 'Meridian',
    // IBM Plex: institutional, engineered — a deliberate counterpoint to
    // Lumina's Geist; Plex Mono keeps figures aligned in the data columns.
    fontBody: '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    fontMono: '"IBM Plex Mono", ui-monospace, monospace',
    fontUrl: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500&display=swap',
    radiusCard: '16px',
    cardShadow: 'none',
    titleSize: '40px',
    titleTracking: '-0.02em',
    cardTitleSize: '24px',
    headerH: '62px',
    barRadius: 8,
    pagePlane: '#ffffff',   // white page…
    surface: '#f2f4f6',     // …grey cards (tonal layer, per the reference)
    inkPrimary: '#0f172a',
    inkSecondary: '#475569',
    inkMuted: '#64748b',
    grid: '#e2e6ea',
    baseline: '#cbd5e1',
    border: 'transparent',
    ai: '#2249c4',
    onAccent: '#ffffff',  // text on an ${C.ai} fill
    human: '#ba1a1a',
    ringTrack: '#dfe3e8',
    tokenDark: '#00288e',
    tokenMid: '#1e40af',
    tokenLight: '#6b86e0',
    track: '#dfe3e8',   // one step darker than the grey card so tracks read
    badgeBg: '#f2f4f6',
    good: '#004c6e',
    bad: '#ba1a1a',
    // Meridian-specific chart character (see the reference screen):
    humanBase: '#dfe3e8',  // human additions read as a light grey plinth
    ringStroke: 12,
    barWidthMax: 96,       // wide, slab-like columns
    // list cards use small uppercase labels, not headings (per the reference)
    listTitleSize: '13px',
    listTitleCaps: 'uppercase',
    listTitleTracking: '.08em',
    listTitleColor: '#475569',
    rowBarH: '3px',   // hairline progress bars, per the reference
    costRequests: '#64748b',  // secondary request-count series on the cost chart
};
