// Server-rendered inline SVG charts. Every chart takes the theme (C) as its
// first argument — no module-level state, so pages can mix themes safely.
import { compact, fmtTime, niceCeil } from './format.mjs';
import { fmtDayLabel } from './dates.mjs';

export function ringSvg(C, pct, size = 148, stroke = C.ringStroke) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, pct)) * c;
  const cx = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${C.ringTrack}" stroke-width="${stroke}"/>
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${C.ai}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${filled} ${c - filled}"
      transform="rotate(-90 ${cx} ${cx})"/>
  </svg>`;
}

// Stacked AI/human additions per day + aligned coding-hours strip, shared x.
export function dailySvg(C, days, width, height) {
  const GUTTER = 52, PAD_R = 12, TOP = 20; // TOP leaves room for the value label
  const plotW = width - GUTTER - PAD_R;
  const hoursH = 64, dateH = 22, gapPanels = 30, hoursTitleH = 16;
  const mainH = height - TOP - hoursH - dateH - gapPanels - hoursTitleH;
  const band = plotW / days.length;
  const barW = Math.min(C.barWidthMax, band * (C.humanBase ? 0.78 : 0.55));

  // 8% headroom so the tallest bar's value label never collides with the top
  const maxLines = niceCeil(Math.max(1, ...days.map((d) => d.aiAdd + d.humanAdd)) * 1.08);
  const maxHours = niceCeil(Math.max(0.5, ...days.map((d) => d.seconds / 3600)));
  const dense = days.length > 10;

  let s = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${C.fontBody}">`;

  // gridlines + ticks (main panel)
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = (maxLines / ticks) * i;
    const y = TOP + mainH - (v / maxLines) * mainH;
    s += `<line x1="${GUTTER}" y1="${y}" x2="${width - PAD_R}" y2="${y}" stroke="${i === 0 ? C.baseline : C.grid}" stroke-width="1"/>`;
    s += `<text x="${GUTTER - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="${C.inkMuted}">${v >= 1000 ? compact(v) : Math.round(v)}</text>`;
  }

  const hoursTop = TOP + mainH + gapPanels + hoursTitleH;
  s += `<text x="${GUTTER}" y="${TOP + mainH + gapPanels + 2}" font-size="11" font-weight="600" fill="${C.inkMuted}" letter-spacing=".04em">CODING HOURS PER DAY</text>`;
  // hours strip gets its own gridlines + tick labels (0 / mid / max)
  const hoursPlotH = hoursH - 16;
  for (let i = 0; i <= 2; i++) {
    const v = (maxHours / 2) * i;
    const y = hoursTop + hoursH - (v / maxHours) * hoursPlotH;
    s += `<line x1="${GUTTER}" y1="${y}" x2="${width - PAD_R}" y2="${y}" stroke="${i === 0 ? C.baseline : C.grid}" stroke-width="1"/>`;
    s += `<text x="${GUTTER - 8}" y="${y + 4}" text-anchor="end" font-size="12" fill="${C.inkMuted}">${+v.toFixed(1)}h</text>`;
  }

  days.forEach((d, i) => {
    const cx = GUTTER + band * i + band / 2;
    const x = cx - barW / 2;
    const total = d.aiAdd + d.humanAdd;

    // --- main panel: stacked flush — human at baseline (square), AI stuck
    // directly on top with a 2px rounded cap (style guide bar radius)
    const humanH = (d.humanAdd / maxLines) * mainH;
    const aiH = (d.aiAdd / maxLines) * mainH;
    const baseY = TOP + mainH;
    // Meridian renders human additions as a light grey plinth with a visible
    // minimum, the way the reference screen does; Lumina keeps the rose series.
    const humanFill = C.humanBase ?? C.human;
    const humanDrawn = C.humanBase ? Math.max(humanH, 10) : humanH;
    if (humanDrawn > 0.5 && (d.humanAdd > 0 || C.humanBase)) {
      s += `<rect x="${x}" y="${baseY - humanDrawn}" width="${barW}" height="${humanDrawn}" fill="${humanFill}"/>`;
    }
    if (aiH > 0.5) {
      const y = baseY - humanDrawn - aiH;
      // cap the radius at a third of the bar so short bars don't read as pills
      const r = Math.min(C.barRadius, aiH / 3, barW / 2);
      s += `<rect x="${x}" y="${y}" width="${barW}" height="${aiH}" rx="${r}" fill="${C.ai}"/>`;
      s += `<rect x="${x}" y="${y + r}" width="${barW}" height="${Math.max(0, aiH - r)}" fill="${C.ai}"/>`;
    }
    // value label on every bar
    if (!d.noData) {
      const y = baseY - humanDrawn - aiH - 7;
      s += `<text x="${cx}" y="${y}" text-anchor="middle" font-size="12" font-weight="500" fill="${C.inkSecondary}">${compact(total)}</text>`;
    } else {
      s += `<text x="${cx}" y="${baseY - 6}" text-anchor="middle" font-size="10" fill="${C.inkMuted}">·</text>`;
    }

    // --- hours strip
    const hh = ((d.seconds / 3600) / maxHours) * hoursPlotH;
    if (hh > 0.5) {
      const rH = Math.min(C.barRadius, hh / 3, barW / 2);
      s += `<rect x="${x}" y="${hoursTop + hoursH - hh}" width="${barW}" height="${hh}" rx="${rH}" fill="${C.tokenLight}"/>`;
      s += `<rect x="${x}" y="${hoursTop + hoursH - hh + rH}" width="${barW}" height="${Math.max(0, hh - rH)}" fill="${C.tokenLight}"/>`;
    }
    if (d.seconds > 0) {
      const label = dense ? `${+(d.seconds / 3600).toFixed(1)}h` : fmtTime(d.seconds);
      s += `<text x="${cx}" y="${hoursTop + hoursH - hh - 5}" text-anchor="middle" font-size="12" font-weight="500" fill="${C.inkSecondary}">${label}</text>`;
    }

    // --- date axis (shared)
    const every = days.length > 10 ? 2 : 1;
    if (i % every === 0) {
      s += `<text x="${cx}" y="${height - 6}" text-anchor="middle" font-size="12" fill="${C.inkMuted}">${fmtDayLabel(d.date)}</text>`;
    }
  });

  s += '</svg>';
  return s;
}
