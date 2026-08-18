// Date helpers. Dates are ISO YYYY-MM-DD strings in the report timezone.
export function todayLocal(tz) {
  return new Date().toLocaleDateString('en-CA', { timeZone: tz });
}

// Accepts a date or datetime; truncates to the date part.
export function parseDateParam(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function datesBetween(start, end, cap = 92) {
  const out = [];
  for (let d = start; d <= end && out.length < cap; d = addDays(d, 1)) out.push(d);
  return out;
}

export function fmtDayLabel(iso) {
  return new Date(iso + 'T00:00:00Z')
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function fmtRange(start, end) {
  return `${fmtDayLabel(start)} – ${fmtDayLabel(end)}, ${end.slice(0, 4)}`;
}

export function nowStamp(tz, suffix = 'WIB') {
  return new Date().toLocaleString('en-US', {
    timeZone: tz, dateStyle: 'medium', timeStyle: 'short',
  }) + ' ' + suffix;
}
