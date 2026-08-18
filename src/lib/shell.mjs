// The page shell: <head>, theme-driven base CSS, the fixed canvas, and the
// scale-to-fit script. Pages supply only their own body and extra CSS.
import { esc } from './format.mjs';
import { CANVAS } from './ui.mjs';

// Pages layer their own layout rules into the base sheet at named slots rather
// than appending them, so a page rule can sit next to the base rule it refines
// (e.g. `.tiles` immediately before `.tile`). Unused slots cost nothing.
const SLOTS = ['afterHeader', 'beforeCardTitle', 'afterCardTitleRow'];

// Marker for an unfilled slot; the whole line is dropped before the sheet is
// emitted, so this string must never appear in real CSS.
const SLOT_EMPTY = '\u0000';

function baseCss(C, cssSlots = {}) {
  // Each `${at(n)}` sits on its own template line, so an unfilled slot must
  // erase that line rather than leave a stray blank one. `||` not `??`, so a
  // slot passed as '' behaves exactly like one that was omitted.
  const at = (name) => cssSlots[name] || SLOT_EMPTY;
  const sheet = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; }
  body {
    background: ${C.pagePlane};
    color: ${C.inkPrimary};
    font-family: ${C.fontBody};
  }
  .mono { font-family: ${C.fontMono}; font-weight: 500; }
  /* Fixed ${CANVAS.w}×${CANVAS.h} canvas (the screenshot frame), scaled to fit the viewport.
     At exactly ${CANVAS.w}×${CANVAS.h} the scale is 1 — pixel-identical for hermes. */
  .page {
    position: absolute; left: 0; top: 0; width: ${CANVAS.w}px; height: ${CANVAS.h}px;
    transform-origin: top left;
    display: flex; flex-direction: column; padding: 22px 28px; gap: 20px;
  }
  .card {
    background: ${C.surface}; border: 1px solid ${C.border}; border-radius: ${C.radiusCard};
    box-shadow: ${C.cardShadow};
    padding: 18px 24px;
  }
  header { display: flex; align-items: center; justify-content: space-between; height: ${C.headerH}; flex: none; }
  .h-title { font-size: ${C.titleSize}; font-weight: 700; letter-spacing: ${C.titleTracking}; line-height: 1.1; }
  .h-sub { font-size: 13px; color: ${C.inkSecondary}; margin-top: 3px; }
  .h-badge {
    background: ${C.badgeBg}; border: 1px solid ${C.border}; border-radius: 999px;
    padding: 8px 16px; font-size: 14px; color: ${C.inkSecondary};
  }
  .h-badge b { color: ${C.inkPrimary}; font-weight: 650; }
${at('afterHeader')}
  .tile { display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 10px 24px; min-height: 0; }
  .tile-label { font-size: 12px; font-weight: 600; color: ${C.inkSecondary}; letter-spacing: .08em; text-transform: uppercase; }
  .tile-value-row { display: flex; align-items: baseline; gap: 10px; }
  .tile-value { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
  .delta { font-size: 12px; font-weight: 600; white-space: nowrap; }
  .delta.good { color: ${C.good}; }
  .delta.bad { color: ${C.bad}; }
  .delta.neutral { color: ${C.inkMuted}; font-weight: 500; }
  .delta-vs { color: ${C.inkMuted}; font-weight: 500; }
  .tile-sub { font-size: 12px; color: ${C.inkSecondary}; }
  .segbar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; margin: 5px 0 4px; }
  .seg-legend { font-size: 11px; color: ${C.inkSecondary}; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-family: ${C.fontMono}; font-weight: 500; }

  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 3px; flex: none; }
${at('beforeCardTitle')}
  .card-title { font-size: ${C.cardTitleSize}; font-weight: 600; line-height: 1.25; }
  .list-card .card-title {
    font-size: ${C.listTitleSize}; text-transform: ${C.listTitleCaps};
    letter-spacing: ${C.listTitleTracking}; color: ${C.listTitleColor};
  }
  .card-title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
${at('afterCardTitleRow')}
  .list-card { display: flex; flex-direction: column; gap: 9px; overflow: hidden; }
  .list-card .card-title { margin-bottom: 2px; }
  .row { display: flex; flex-direction: column; gap: 4px; }
  .row-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 13px; }
  .row-name { color: ${C.inkPrimary}; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-right: 10px; }
  .row-val { color: ${C.inkSecondary}; white-space: nowrap; font-family: ${C.fontMono}; font-weight: 500; font-size: 12px; }
  .row-track { height: ${C.rowBarH}; background: ${C.track}; border-radius: 999px; }
  .row-bar { height: ${C.rowBarH}; background: ${C.ai}; border-radius: 999px; }
  .empty { font-size: 13px; color: ${C.inkMuted}; padding: 12px 0; }

  footer { display: flex; justify-content: space-between; font-size: 11px; color: ${C.inkMuted}; flex: none; }

  .error-card { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
  .error-title { font-size: 20px; font-weight: 700; }
  .error-msg { font-size: 13px; color: ${C.inkSecondary}; max-width: 700px; text-align: center; }`;
  return sheet.split('\n').filter((l) => l !== SLOT_EMPTY).join('\n');
}

// Scale whatever the page actually measures, not a hardcoded canvas size.
// The dashboard is a fixed CANVAS-sized box, so it measures exactly that and
// still lands on scale 1 at that viewport. The news sheet sets its own width
// per column count and `height: auto`, so only a live measurement fits it.
//
// offsetWidth/offsetHeight are the untransformed border-box, so re-measuring
// after a scale is applied returns the same numbers (no feedback loop). The
// max(1, …) guards a zero measurement from producing a NaN/Infinity scale.
const FIT_SCRIPT = `    (function () {
      var page = document.querySelector('.page');
      function fit() {
        var w = Math.max(1, page.offsetWidth), h = Math.max(1, page.offsetHeight);
        var s = Math.min(innerWidth / w, innerHeight / h);
        page.style.transform = 'scale(' + s + ')';
        page.style.left = Math.max(0, (innerWidth - w * s) / 2) + 'px';
        page.style.top = Math.max(0, (innerHeight - h * s) / 2) + 'px';
      }
      fit();
      addEventListener('resize', fit);
    })();`;

export function pageHeader({ title, subtitle, badge = '' }) {
  return `<header>
      <div>
        <div class="h-title">${esc(title)}</div>
        <div class="h-sub">${esc(subtitle)}</div>
      </div>
      ${badge}
    </header>`;
}

export function renderShell({ C, title, css = '', cssSlots = {}, body, footerLeft, footerRight }) {
  for (const name of Object.keys(cssSlots)) {
    if (!SLOTS.includes(name)) throw new Error(`unknown css slot: ${name}`);
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${C.fontUrl}" rel="stylesheet">
<style>${baseCss(C, cssSlots)}${css ? `\n${css}` : ''}
</style></head>
<body>
  <div class="page">
    ${body}
    <footer>
      <span>${esc(footerLeft)}</span>
      <span>${esc(footerRight)}</span>
    </footer>
  </div>
  <script>
${FIT_SCRIPT}
  </script>
</body></html>`;
}
