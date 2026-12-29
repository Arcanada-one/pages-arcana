import crypto from "node:crypto";

export const CURATED_COMPONENT_STYLES = `
:root {
  --pa-bg: #ffffff;
  --pa-surface: #f8fafc;
  --pa-border: #e2e8f0;
  --pa-text: #0f172a;
  --pa-muted: #475569;
  --pa-accent: #2563eb;
  --pa-success: #15803d;
  --pa-warning: #b45309;
  --pa-danger: #b91c1c;
  --pa-badge-bg: #e2e8f0;
  --pa-badge-text: #1e293b;
  --pa-badge-info-bg: #dbeafe;
  --pa-badge-info-text: #1e40af;
  --pa-badge-success-bg: #dcfce7;
  --pa-badge-success-text: #166534;
  --pa-badge-warning-bg: #fef3c7;
  --pa-badge-warning-text: #92400e;
  --pa-badge-danger-bg: #fee2e2;
  --pa-badge-danger-text: #991b1b;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.55;
  color: var(--pa-text);
  background: var(--pa-bg);
}
/* The author frame spans the viewport so a page background set on html/body (scoped to .pa-user) fills the page. */
.pa-user-frame { contain: layout paint style !important; position: relative !important; isolation: isolate !important; overflow: hidden !important; z-index: 0 !important; flex: 1 0 auto; display: flex; flex-direction: column; }
.pa-user { position: relative; flex: 1 0 auto; padding: 54px 24px 48px; }
.pa-root { max-width: 1080px; margin: 0 auto; }
img { max-width: 100%; height: auto; border-radius: 8px; }
table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--pa-border); }
th { background: var(--pa-surface); font-weight: 600; }
.pa-kpi-grid { display: grid; gap: 14px; margin: 16px 0; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.pa-kpi-grid.pa-cols-2 { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
.pa-kpi-grid.pa-cols-3 { grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
.pa-kpi-grid.pa-cols-4 { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
.pa-metric { background: var(--pa-surface); border: 1px solid var(--pa-border); border-radius: 10px; padding: 14px 16px; }
.pa-metric-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--pa-muted); }
.pa-metric-value { font-size: 26px; font-weight: 700; margin-top: 4px; color: var(--pa-text); }
.pa-metric-delta { font-size: 13px; margin-top: 4px; font-weight: 600; }
.pa-tone-positive { color: var(--pa-success); }
.pa-tone-warning { color: var(--pa-warning); }
.pa-tone-critical { color: var(--pa-danger); }
.pa-tone-neutral { color: var(--pa-muted); }
.pa-callout { border-left: 4px solid var(--pa-accent); background: var(--pa-surface); border-radius: 0 8px 8px 0; padding: 14px 16px; margin: 16px 0; }
.pa-callout-success { border-left-color: var(--pa-success); }
.pa-callout-warning { border-left-color: var(--pa-warning); }
.pa-callout-danger { border-left-color: var(--pa-danger); }
.pa-callout-title { font-weight: 700; margin-bottom: 4px; }
.pa-bar-chart { background: var(--pa-surface); border: 1px solid var(--pa-border); border-radius: 10px; padding: 16px; margin: 16px 0; }
.pa-bar-chart-title { font-weight: 700; margin-bottom: 12px; }
.pa-bar-row { display: grid; grid-template-columns: 160px 1fr 72px; align-items: center; gap: 10px; margin: 8px 0; font-size: 14px; }
.pa-bar-track { background: var(--pa-border); height: 12px; border-radius: 999px; overflow: hidden; }
.pa-bar-fill { background: var(--pa-accent); height: 100%; border-radius: 999px; }
.pa-bar-val { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
.pa-timeline { border-left: 2px solid var(--pa-border); margin: 16px 0 16px 8px; padding-left: 18px; }
.pa-timeline-title { font-weight: 700; margin: 0 0 10px -20px; }
.pa-milestone { margin: 0 0 14px; position: relative; }
.pa-milestone-head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
.pa-milestone-date { font-size: 12px; color: var(--pa-muted); font-weight: 600; }
.pa-milestone-title { font-weight: 600; }
.pa-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--pa-badge-bg); color: var(--pa-badge-text); }
.pa-badge-info { background: var(--pa-badge-info-bg); color: var(--pa-badge-info-text); }
.pa-badge-success { background: var(--pa-badge-success-bg); color: var(--pa-badge-success-text); }
.pa-badge-warning { background: var(--pa-badge-warning-bg); color: var(--pa-badge-warning-text); }
.pa-badge-danger { background: var(--pa-badge-danger-bg); color: var(--pa-badge-danger-text); }
`.trim();

/**
 * Static platform-only theme bootstrap & persistence script (zero user input).
 * - Only Light or Dark mode (no Auto option).
 * - On first visit, reads OS prefers-color-scheme and persists it to localStorage ("pages_arcana_theme").
 * - Subsequent visits restore the saved choice; clicking Light/Dark updates localStorage.
 * - Authorized exclusively by its exact SHA-256 hash in the renderer CSP script-src directive.
 */
export const PLATFORM_THEME_SCRIPT = `(function(){
"use strict";
var K="pages_arcana_theme";
var l=document.getElementById("pa-theme-light");
var d=document.getElementById("pa-theme-dark");
if(!l||!d)return;
var t=null;
try{t=window.localStorage.getItem(K);}catch(_e){}
if(t!=="light"&&t!=="dark"){
  try{t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}catch(_e){t="light";}
  try{window.localStorage.setItem(K,t);}catch(_e){}
}
if(t==="dark"){d.checked=true;l.checked=false;}else{l.checked=true;d.checked=false;}
function save(v){try{window.localStorage.setItem(K,v);}catch(_e){}}
l.addEventListener("change",function(){if(l.checked)save("light");});
d.addEventListener("change",function(){if(d.checked)save("dark");});
})();`;

export const PLATFORM_THEME_SCRIPT_CSP_HASH = `sha256-${crypto
  .createHash("sha256")
  .update(PLATFORM_THEME_SCRIPT, "utf8")
  .digest("base64")}`;

/**
 * Theme script of the framed document (`/<code>?frame=1`). The document has an opaque origin and no storage.
 * - Inside the viewer shell the first word comes from the frame's name, before the first paint; a click tells the
 *   shell which of the two words was chosen; later words are taken only from the parent window on this origin.
 * - Opened on its own, the document follows prefers-color-scheme and the switch works for that view.
 */
export const FRAME_THEME_SCRIPT = `(function(){
"use strict";
var l=document.getElementById("pa-theme-light");
var d=document.getElementById("pa-theme-dark");
if(!l||!d)return;
var shell=window.parent!==window?window.parent:null;
function known(v){return v==="light"||v==="dark";}
function show(v){d.checked=v==="dark";l.checked=v==="light";}
var t=shell?window.name:"";
if(!known(t))t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
show(t);
if(!shell)return;
function tell(){shell.postMessage(d.checked?"dark":"light",window.location.origin);}
l.addEventListener("change",tell);
d.addEventListener("change",tell);
window.addEventListener("message",function(e){
  if(e.source===shell&&e.origin===window.location.origin&&known(e.data))show(e.data);
});
document.documentElement.className="pa-framed";
})();`;

export const FRAME_THEME_SCRIPT_CSP_HASH = `sha256-${crypto
  .createHash("sha256")
  .update(FRAME_THEME_SCRIPT, "utf8")
  .digest("base64")}`;

/** Print link beside the theme switch, visible only inside the viewer shell (the script sets `pa-framed`). */
export const PRINT_LINK_STYLES = `
.pa-theme-bar { gap: 8px !important; }
.pa-print-link { display: none !important; }
.pa-framed .pa-print-link {
  display: inline-flex !important;
  align-items: center !important;
  padding: 8px 12px !important;
  border-radius: 999px !important;
  border: 1px solid rgba(15, 23, 42, 0.16) !important;
  background: rgba(255, 255, 255, 0.94) !important;
  color: #475569 !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  text-decoration: none !important;
}
.pa-print-link:hover { color: #0f172a !important; }
.pa-print-link:focus-visible { outline: 2px solid #2563eb !important; outline-offset: 2px !important; }
#pa-theme-dark:checked ~ .pa-theme-bar .pa-print-link {
  background: rgba(15, 23, 42, 0.92) !important;
  border-color: rgba(148, 163, 184, 0.28) !important;
  color: #cbd5e1 !important;
}
#pa-theme-dark:checked ~ .pa-theme-bar .pa-print-link:hover { color: #ffffff !important; }
`.trim();

/**
 * Platform 2-state Light/Dark theme switcher, full Dark/Light style overrides (PA-16/PA-17),
 * and mandatory platform footer styles (PA-18).
 * Emitted in a platform <style> AFTER the author <style> so sibling combinators
 * (#pa-theme-dark:checked ~ .pa-user-frame / #pa-theme-light:checked ~ .pa-user-frame)
 * reliably override author colors while preserving PA-SEC-03 isolation.
 */
export const THEME_SWITCHER_STYLES = `
/* Platform theme switcher controls (outside .pa-user-frame) */
.pa-theme-input {
  position: fixed !important;
  width: 1px !important;
  height: 1px !important;
  padding: 0 !important;
  margin: -1px !important;
  overflow: hidden !important;
  clip: rect(0, 0, 0, 0) !important;
  white-space: nowrap !important;
  border: 0 !important;
  opacity: 0 !important;
  pointer-events: none !important;
}
.pa-theme-bar {
  position: fixed !important;
  top: 12px !important;
  right: 16px !important;
  z-index: 2147483647 !important;
  display: flex !important;
  align-items: center !important;
  margin: 0 !important;
  padding: 0 !important;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  line-height: 1 !important;
}
.pa-theme-switch {
  display: inline-flex !important;
  align-items: center !important;
  gap: 2px !important;
  padding: 3px !important;
  border-radius: 999px !important;
  background: rgba(255, 255, 255, 0.94) !important;
  border: 1px solid rgba(15, 23, 42, 0.16) !important;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08) !important;
  backdrop-filter: blur(10px) !important;
  -webkit-backdrop-filter: blur(10px) !important;
}
.pa-theme-opt {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  padding: 5px 11px !important;
  border-radius: 999px !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  letter-spacing: 0.01em !important;
  color: #475569 !important;
  background: transparent !important;
  cursor: pointer !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  transition: background-color 140ms ease, color 140ms ease !important;
}
.pa-theme-opt:hover {
  color: #0f172a !important;
}
#pa-theme-light:checked ~ .pa-theme-bar .pa-theme-opt-light,
#pa-theme-light:checked ~ .pa-theme-bar .pa-theme-opt-light:hover {
  background: #0f172a !important;
  color: #ffffff !important;
}
#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-switch {
  background: rgba(15, 23, 42, 0.92) !important;
  border-color: rgba(148, 163, 184, 0.28) !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.45) !important;
}
#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-opt {
  color: #cbd5e1 !important;
}
#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-opt:hover {
  color: #ffffff !important;
}
#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-opt-dark,
#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-opt-dark:hover {
  background: #f8fafc !important;
  color: #0f172a !important;
}
#pa-theme-light:focus-visible ~ .pa-theme-bar .pa-theme-opt-light,
#pa-theme-dark:focus-visible ~ .pa-theme-bar .pa-theme-opt-dark {
  outline: 2px solid #2563eb !important;
  outline-offset: 2px !important;
}

/* Platform footer (outside .pa-user-frame, PA-SEC-03 protected, PA-18) */
.pa-platform-footer {
  display: block !important;
  width: 100% !important;
  margin: 0 !important;
  padding: 14px 24px !important;
  border-top: 1px solid #e2e8f0 !important;
  background-color: #f8fafc !important;
  color: #475569 !important;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  font-size: 13px !important;
  line-height: 1.5 !important;
  text-align: center !important;
}
.pa-platform-footer-inner {
  max-width: 1080px !important;
  margin: 0 auto !important;
  display: flex !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 8px !important;
}
.pa-platform-footer a {
  color: #1d4ed8 !important;
  text-decoration: none !important;
  font-weight: 600 !important;
}
.pa-platform-footer a:hover {
  text-decoration: underline !important;
}
.pa-platform-footer-sep {
  opacity: 0.55 !important;
}
#pa-theme-dark:checked ~ .pa-platform-footer {
  border-top-color: #263042 !important;
  background-color: #0b0f17 !important;
  color: #94a3b8 !important;
}
#pa-theme-dark:checked ~ .pa-platform-footer a {
  color: #7dd3fc !important;
}
#pa-theme-dark:checked ~ .pa-platform-footer a:hover {
  color: #bae6fd !important;
}

@media print {
  .pa-theme-bar { display: none !important; }
}

/* ===== FORCED DARK THEME ===== */
html:has(#pa-theme-dark:checked),
body:has(> #pa-theme-dark:checked) {
  color-scheme: dark !important;
  background-color: #0b0f17 !important;
  color: #dbe4f0 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame {
  color-scheme: dark !important;
  background-color: #0b0f17 !important;
  color: #dbe4f0 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user,
#pa-theme-dark:checked ~ .pa-user-frame .pa-user * {
  --pa-bg: #0b0f17 !important;
  --pa-surface: #141923 !important;
  --pa-border: #263042 !important;
  --pa-text: #dbe4f0 !important;
  --pa-muted: #94a3b8 !important;
  --pa-accent: #60a5fa !important;
  --pa-success: #4ade80 !important;
  --pa-warning: #fbbf24 !important;
  --pa-danger: #f87171 !important;
  --pa-badge-bg: #1f2937 !important;
  --pa-badge-text: #e2e8f0 !important;
  --pa-badge-info-bg: #172554 !important;
  --pa-badge-info-text: #93c5fd !important;
  --pa-badge-success-bg: #052e16 !important;
  --pa-badge-success-text: #86efac !important;
  --pa-badge-warning-bg: #451a03 !important;
  --pa-badge-warning-text: #fde68a !important;
  --pa-badge-danger-bg: #450a0a !important;
  --pa-badge-danger-text: #fca5a5 !important;
  --page: #0b0f17 !important;
  --bg: #0b0f17 !important;
  --bg-page: #0b0f17 !important;
  --background: #0b0f17 !important;
  --surf: #141923 !important;
  --surface: #141923 !important;
  --bg-surface: #141923 !important;
  --card: #141923 !important;
  --card-bg: #141923 !important;
  --panel: #141923 !important;
  --tx: #dbe4f0 !important;
  --tx2: #94a3b8 !important;
  --text: #dbe4f0 !important;
  --text-primary: #f1f5f9 !important;
  --text-secondary: #cbd5e1 !important;
  --text-muted: #94a3b8 !important;
  --muted: #94a3b8 !important;
  --fg: #dbe4f0 !important;
  --ink: #dbe4f0 !important;
  --border: #263042 !important;
  --grid: #263042 !important;
  --line: #263042 !important;
  --divider: #263042 !important;
  --track: #1e293b !important;
  --empty: #1e2532 !important;
  --code-bg: #111827 !important;
  --s1: #2563eb !important;
  --pos2: #6aabf1 !important;
  --pos1: #1757ac !important;
  --mid: #5a5a5a !important;
  --neg1: #a33232 !important;
  --neg2: #f08a80 !important;
  --c2: #e76624 !important;
  --base: #7a7a7a !important;
  --on-pos2: #0b0f17 !important;
  --on-pos1: #ffffff !important;
  --on-mid: #ffffff !important;
  --on-neg1: #ffffff !important;
  --on-neg2: #0b0f17 !important;
  --surf2: #1e2430 !important;
  --svg-bg: #12161f !important;
  --svg-grid: #263042 !important;
  --svg-axis: #64748b !important;
  --s2: #3fb950 !important;
  --c-warn: #f0b429 !important;
  --c-bad: #f47067 !important;
  --tip-bg: #1e293b !important;
  --tip-tx: #f8fafc !important;
  --tip-bd: #475569 !important;
  --banner-bg: #241c09 !important;
  --banner-bd: #9e6a03 !important;
  --banner-tx: #f6d58b !important;
  --sweet-bg: #122236 !important;
  --sweet-bd: #388bfd !important;
  --badge-ok-bg: #122d1e !important;
  --badge-ok-tx: #56d364 !important;
  --badge-dom-bg: #21252b !important;
  --badge-dom-tx: #94a3b8 !important;
  --hm-hi-bg: #123322 !important;
  --hm-hi-tx: #7ee787 !important;
  --hm-md-bg: #332609 !important;
  --hm-md-tx: #f2cc60 !important;
  --hm-lo-bg: #381618 !important;
  --hm-lo-tx: #ff938a !important;
}
#pa-theme-dark:checked ~ .pa-user-frame > .pa-user,
#pa-theme-dark:checked ~ .pa-user-frame .pa-root {
  background-color: #0b0f17 !important;
  background-image: none !important;
  color: #dbe4f0 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :where(
  main, header, footer, nav, section, article,
  p, ul, ol, li, dl, dt, dd,
  div:has(*):not(:has(> :only-child:empty[style*="width"])):not(.pa-bar-track):not(.pa-bar-fill):not([class*="bar" i]):not([class*="fill" i]):not([class*="track" i]):not([class*="swatch" i]):not([class*="dot" i]):not([class*="progress" i]):not([class*="meter" i]):not(.sb):not(.tr):not(.fl):not(.sseg):not(.p-dot):not(.vbar),
  div:not(:empty):not(:has(*)):not([style*="width"]):not(.pa-bar-track):not(.pa-bar-fill):not([class*="bar" i]):not([class*="fill" i]):not([class*="track" i]):not([class*="swatch" i]):not([class*="dot" i]):not([class*="progress" i]):not([class*="meter" i]):not(.sb > div):not(.tr):not(.fl):not(.p1):not(.p2):not(.n1):not(.n2):not(.md):not(.em):not(.sseg):not(.p-dot):not(.vbar)
) {
  background-color: transparent !important;
  background-image: none !important;
  color: #dbe4f0 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(
  aside, details, figure, blockquote,
  .pa-metric, .pa-callout, .pa-bar-chart,
  .card, .kpi, .panel, .box, .tile, .callout, .alert, .banner, .well, .surface, .sheet, .modal, .stat, .summary, .widget, .lang-sw,
  .take, .ask, .highlight, .notice, :not(span).tip, .info, .warn, .warning, .matrix,
  [class$="-card" i], [class*="-card " i], [class^="card-" i],
  [class$="-panel" i], [class$="-box" i], [class$="-tile" i], [class$="-callout" i], [class$="-alert" i], [class$="-banner" i]
) {
  background-color: #141923 !important;
  background-image: none !important;
  color: #dbe4f0 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pick {
  background-color: #141923 !important;
  background-image: none !important;
  color: #dbe4f0 !important;
  border-right-color: #263042 !important;
  border-bottom-color: #263042 !important;
  border-left-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(table, tbody, tfoot, tbody tr) {
  background-color: transparent !important;
  background-image: none !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(tr.marked, tr.highlight, tr.selected, tr.marked td, tr.highlight td) {
  background-color: #1b2434 !important;
  color: #f1f5f9 !important;
  border-color: #334155 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(thead, thead tr, th) {
  background-color: #1b2230 !important;
  background-image: none !important;
  color: #f1f5f9 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :where(td:not(.c):not(.p1):not(.p2):not(.n1):not(.n2):not(.md):not(.em):not([class*="g-"]):not([class*="heat" i])) {
  background-color: transparent !important;
  background-image: none !important;
  color: #dbe4f0 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(h1, h2, h3, h4, h5, h6, strong, b, dt, summary, caption, .pa-metric-value, .pa-callout-title, .pa-bar-chart-title, .pa-timeline-title, .pa-milestone-title, .key) {
  color: #f1f5f9 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :where(p, li, dd, em, i, u, s, abbr, time) {
  color: #dbe4f0 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :where(span:not(:empty):not(.pa-badge):not([class*="badge" i]):not([class*="pill" i]):not([class*="tag" i]):not([class*="chip" i]):not([class*="act" i]):not([class*="btn" i]):not([class*="tone-" i]):not(.sw):not(.hm-hi):not(.hm-md):not(.hm-lo):not(.b-ok):not(.b-dom):not(.d-pos):not(.d-neg):not(.d-neu):not(.tip-pop):not(.qi):not([class*="tooltip" i])) {
  color: inherit !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(.sub, .subtitle, .muted, .meta, .secondary, .caption, .hint, .sources, .eyebrow, .index, small, figcaption, .pa-metric-label, .pa-milestone-date, .pa-tone-neutral, .kpi .l, .kpi .n, .pick .k),
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(p, span, small, figcaption, div).note:not(:has(section, article, h1, h2, h3)) {
  color: #94a3b8 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user a {
  color: #7dd3fc !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user a:hover {
  color: #bae6fd !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user a:is([class*="btn" i], [class*="button" i]) {
  background-color: #1e293b !important;
  color: #f1f5f9 !important;
  border-color: #334155 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user pre {
  background-color: #090d14 !important;
  color: #e2e8f0 !important;
  border-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(code, kbd, samp) {
  background-color: #1e293b !important;
  color: #f1f5f9 !important;
  border-color: #334155 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user pre code {
  background-color: transparent !important;
  border: 0 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(.tag, .pill, .chip, .badge, [class$="-tag" i], [class$="-badge" i], [class$="-pill" i]) {
  background-color: #1e293b !important;
  color: #cbd5e1 !important;
  border-color: #334155 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user mark {
  background-color: #422006 !important;
  color: #fef08a !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user hr {
  border-color: #263042 !important;
  background-color: #263042 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-tone-positive { color: #4ade80 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-tone-warning { color: #fbbf24 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-tone-critical { color: #f87171 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-callout { border-left-color: #60a5fa !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-success { border-left-color: #4ade80 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-warning { border-left-color: #fbbf24 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-danger { border-left-color: #f87171 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-bar-track { background-color: #263042 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-bar-fill { background-color: #3b82f6 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-timeline { border-left-color: #263042 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge { background-color: #1f2937 !important; color: #e2e8f0 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-info { background-color: #172554 !important; color: #93c5fd !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-success { background-color: #052e16 !important; color: #86efac !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-warning { background-color: #451a03 !important; color: #fde68a !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-danger { background-color: #450a0a !important; color: #fca5a5 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user a.tip-trig,
#pa-theme-dark:checked ~ .pa-user-frame .pa-user a.tip-trig:hover {
  color: inherit !important;
  text-decoration: none !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(.tip-pop, .tooltip, [role="tooltip"], [class*="tooltip" i]) {
  background-color: #1e293b !important;
  color: #f8fafc !important;
  border-color: #475569 !important;
}
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .hm-hi { background-color: #123322 !important; color: #7ee787 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .hm-md { background-color: #332609 !important; color: #f2cc60 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .hm-lo { background-color: #381618 !important; color: #ff938a !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .b-ok { background-color: #122d1e !important; color: #56d364 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .b-dom { background-color: #21252b !important; color: #cbd5e1 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .d-pos { color: #3fb950 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .d-neg { color: #f47067 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .d-neu { color: #94a3b8 !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user :is(.kpi.hl, tr.sweet, tr.sweet td) { background-color: #122236 !important; border-color: #388bfd !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user .banner { background-color: #241c09 !important; border-color: #9e6a03 !important; color: #f6d58b !important; }
#pa-theme-dark:checked ~ .pa-user-frame .pa-user img {
  background-color: transparent !important;
  filter: none !important;
}

/* ===== FORCED LIGHT THEME ===== */
html:has(#pa-theme-light:checked),
body:has(> #pa-theme-light:checked) {
  color-scheme: light !important;
  background-color: #f8fafc !important;
  color: #1e293b !important;
}
#pa-theme-light:checked ~ .pa-user-frame {
  color-scheme: light !important;
  background-color: #f8fafc !important;
  color: #1e293b !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user,
#pa-theme-light:checked ~ .pa-user-frame .pa-user * {
  --pa-bg: #f8fafc !important;
  --pa-surface: #ffffff !important;
  --pa-border: #e2e8f0 !important;
  --pa-text: #1e293b !important;
  --pa-muted: #475569 !important;
  --pa-accent: #2563eb !important;
  --pa-success: #15803d !important;
  --pa-warning: #b45309 !important;
  --pa-danger: #b91c1c !important;
  --pa-badge-bg: #e2e8f0 !important;
  --pa-badge-text: #1e293b !important;
  --pa-badge-info-bg: #dbeafe !important;
  --pa-badge-info-text: #1e40af !important;
  --pa-badge-success-bg: #dcfce7 !important;
  --pa-badge-success-text: #166534 !important;
  --pa-badge-warning-bg: #fef3c7 !important;
  --pa-badge-warning-text: #92400e !important;
  --pa-badge-danger-bg: #fee2e2 !important;
  --pa-badge-danger-text: #991b1b !important;
  --page: #f8fafc !important;
  --bg: #f8fafc !important;
  --bg-page: #f8fafc !important;
  --background: #f8fafc !important;
  --surf: #ffffff !important;
  --surface: #ffffff !important;
  --bg-surface: #ffffff !important;
  --card: #ffffff !important;
  --card-bg: #ffffff !important;
  --panel: #ffffff !important;
  --tx: #1e293b !important;
  --tx2: #475569 !important;
  --text: #1e293b !important;
  --text-primary: #0f172a !important;
  --text-secondary: #334155 !important;
  --text-muted: #475569 !important;
  --muted: #475569 !important;
  --fg: #1e293b !important;
  --ink: #1e293b !important;
  --border: #e2e8f0 !important;
  --grid: #e2e8f0 !important;
  --line: #e2e8f0 !important;
  --divider: #e2e8f0 !important;
  --track: #e3effc !important;
  --empty: #efefef !important;
  --code-bg: #f1f5f9 !important;
  --s1: #257de0 !important;
  --pos2: #1b64be !important;
  --pos1: #84b9f3 !important;
  --mid: #c9c9c9 !important;
  --neg1: #f19a8f !important;
  --neg2: #c8302f !important;
  --c2: #f47230 !important;
  --base: #9c9c9c !important;
  --on-pos2: #ffffff !important;
  --on-pos1: #0b0b0b !important;
  --on-mid: #0b0b0b !important;
  --on-neg1: #0b0b0b !important;
  --on-neg2: #ffffff !important;
  --surf2: #f0f3f7 !important;
  --svg-bg: #fbfcfe !important;
  --svg-grid: #e2e8f0 !important;
  --svg-axis: #94a3b8 !important;
  --s2: #0e9f6e !important;
  --c-warn: #d97706 !important;
  --c-bad: #c8302f !important;
  --tip-bg: #0f172a !important;
  --tip-tx: #f8fafc !important;
  --tip-bd: #334155 !important;
  --banner-bg: #fff8e6 !important;
  --banner-bd: #f0b429 !important;
  --banner-tx: #5c3d00 !important;
  --sweet-bg: #eef6ff !important;
  --sweet-bd: #257de0 !important;
  --badge-ok-bg: #e6f6ec !important;
  --badge-ok-tx: #12613a !important;
  --badge-dom-bg: #f1f3f5 !important;
  --badge-dom-tx: #475569 !important;
  --hm-hi-bg: #d6f5e3 !important;
  --hm-hi-tx: #0d5432 !important;
  --hm-md-bg: #fef3c7 !important;
  --hm-md-tx: #7c4700 !important;
  --hm-lo-bg: #fde8e8 !important;
  --hm-lo-tx: #8a1c1c !important;
}
#pa-theme-light:checked ~ .pa-user-frame > .pa-user,
#pa-theme-light:checked ~ .pa-user-frame .pa-root {
  background-color: #f8fafc !important;
  background-image: none !important;
  color: #1e293b !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :where(
  main, header, footer, nav, section, article,
  p, ul, ol, li, dl, dt, dd,
  div:has(*):not(:has(> :only-child:empty[style*="width"])):not(.pa-bar-track):not(.pa-bar-fill):not([class*="bar" i]):not([class*="fill" i]):not([class*="track" i]):not([class*="swatch" i]):not([class*="dot" i]):not([class*="progress" i]):not([class*="meter" i]):not(.sb):not(.tr):not(.fl):not(.sseg):not(.p-dot):not(.vbar),
  div:not(:empty):not(:has(*)):not([style*="width"]):not(.pa-bar-track):not(.pa-bar-fill):not([class*="bar" i]):not([class*="fill" i]):not([class*="track" i]):not([class*="swatch" i]):not([class*="dot" i]):not([class*="progress" i]):not([class*="meter" i]):not(.sb > div):not(.tr):not(.fl):not(.p1):not(.p2):not(.n1):not(.n2):not(.md):not(.em):not(.sseg):not(.p-dot):not(.vbar)
) {
  background-color: transparent !important;
  background-image: none !important;
  color: #1e293b !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(
  aside, details, figure, blockquote,
  .pa-metric, .pa-callout, .pa-bar-chart,
  .card, .kpi, .panel, .box, .tile, .callout, .alert, .banner, .well, .surface, .sheet, .modal, .stat, .summary, .widget, .lang-sw,
  .take, .ask, .highlight, .notice, :not(span).tip, .info, .warn, .warning, .matrix,
  [class$="-card" i], [class*="-card " i], [class^="card-" i],
  [class$="-panel" i], [class$="-box" i], [class$="-tile" i], [class$="-callout" i], [class$="-alert" i], [class$="-banner" i]
) {
  background-color: #ffffff !important;
  background-image: none !important;
  color: #1e293b !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pick {
  background-color: #ffffff !important;
  background-image: none !important;
  color: #1e293b !important;
  border-right-color: #e2e8f0 !important;
  border-bottom-color: #e2e8f0 !important;
  border-left-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(table, tbody, tfoot, tbody tr) {
  background-color: transparent !important;
  background-image: none !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(tr.marked, tr.highlight, tr.selected, tr.marked td, tr.highlight td) {
  background-color: #f1f5f9 !important;
  color: #0f172a !important;
  border-color: #cbd5e1 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(thead, thead tr, th) {
  background-color: #f1f5f9 !important;
  background-image: none !important;
  color: #0f172a !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :where(td:not(.c):not(.p1):not(.p2):not(.n1):not(.n2):not(.md):not(.em):not([class*="g-"]):not([class*="heat" i])) {
  background-color: transparent !important;
  background-image: none !important;
  color: #1e293b !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(h1, h2, h3, h4, h5, h6, strong, b, dt, summary, caption, .pa-metric-value, .pa-callout-title, .pa-bar-chart-title, .pa-timeline-title, .pa-milestone-title, .key) {
  color: #0f172a !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :where(p, li, dd, em, i, u, s, abbr, time) {
  color: #1e293b !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :where(span:not(:empty):not(.pa-badge):not([class*="badge" i]):not([class*="pill" i]):not([class*="tag" i]):not([class*="chip" i]):not([class*="act" i]):not([class*="btn" i]):not([class*="tone-" i]):not(.sw):not(.hm-hi):not(.hm-md):not(.hm-lo):not(.b-ok):not(.b-dom):not(.d-pos):not(.d-neg):not(.d-neu):not(.tip-pop):not(.qi):not([class*="tooltip" i])) {
  color: inherit !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(.sub, .subtitle, .muted, .meta, .secondary, .caption, .hint, .sources, .eyebrow, .index, small, figcaption, .pa-metric-label, .pa-milestone-date, .pa-tone-neutral, .kpi .l, .kpi .n, .pick .k),
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(p, span, small, figcaption, div).note:not(:has(section, article, h1, h2, h3)) {
  color: #475569 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user a {
  color: #1d4ed8 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user a:hover {
  color: #1e40af !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user a:is([class*="btn" i], [class*="button" i]) {
  background-color: #f1f5f9 !important;
  color: #0f172a !important;
  border-color: #cbd5e1 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user pre {
  background-color: #f1f5f9 !important;
  color: #0f172a !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(code, kbd, samp) {
  background-color: #f1f5f9 !important;
  color: #0f172a !important;
  border-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user pre code {
  background-color: transparent !important;
  border: 0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(.tag, .pill, .chip, .badge, [class$="-tag" i], [class$="-badge" i], [class$="-pill" i]) {
  background-color: #f1f5f9 !important;
  color: #334155 !important;
  border-color: #cbd5e1 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user mark {
  background-color: #fef08a !important;
  color: #1e293b !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user hr {
  border-color: #e2e8f0 !important;
  background-color: #e2e8f0 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-tone-positive { color: #15803d !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-tone-warning { color: #b45309 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-tone-critical { color: #b91c1c !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-callout { border-left-color: #2563eb !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-success { border-left-color: #15803d !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-warning { border-left-color: #b45309 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-danger { border-left-color: #b91c1c !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-bar-track { background-color: #e2e8f0 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-bar-fill { background-color: #2563eb !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-timeline { border-left-color: #e2e8f0 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-badge { background-color: #e2e8f0 !important; color: #1e293b !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-info { background-color: #dbeafe !important; color: #1e40af !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-success { background-color: #dcfce7 !important; color: #166534 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-warning { background-color: #fef3c7 !important; color: #92400e !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-danger { background-color: #fee2e2 !important; color: #991b1b !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user a.tip-trig,
#pa-theme-light:checked ~ .pa-user-frame .pa-user a.tip-trig:hover {
  color: inherit !important;
  text-decoration: none !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(.tip-pop, .tooltip, [role="tooltip"], [class*="tooltip" i]) {
  background-color: #0f172a !important;
  color: #f8fafc !important;
  border-color: #334155 !important;
}
#pa-theme-light:checked ~ .pa-user-frame .pa-user .hm-hi { background-color: #d6f5e3 !important; color: #0d5432 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .hm-md { background-color: #fef3c7 !important; color: #7c4700 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .hm-lo { background-color: #fde8e8 !important; color: #8a1c1c !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .b-ok { background-color: #e6f6ec !important; color: #12613a !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .b-dom { background-color: #f1f3f5 !important; color: #475569 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .d-pos { color: #0e9f6e !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .d-neg { color: #c8302f !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .d-neu { color: #475569 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user :is(.kpi.hl, tr.sweet, tr.sweet td) { background-color: #eef6ff !important; border-color: #257de0 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user .banner { background-color: #fff8e6 !important; border-color: #f0b429 !important; color: #5c3d00 !important; }
#pa-theme-light:checked ~ .pa-user-frame .pa-user img {
  background-color: transparent !important;
  filter: none !important;
}
`.trim();

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeTone(raw: string | undefined, allowed: readonly string[], fallback: string): string {
  const norm = (raw ?? "").trim().toLowerCase();
  return allowed.includes(norm) ? norm : fallback;
}

export function renderCuratedComponent(
  tagName: string,
  attrs: Record<string, string>,
  sanitizedInnerHtml: string
): string | null {
  switch (tagName) {
    case "pa-kpi-grid": {
      const cols = ["2", "3", "4"].includes(attrs.columns ?? "") ? attrs.columns : "3";
      return `<div class="pa-kpi-grid pa-cols-${cols}">${sanitizedInnerHtml}</div>`;
    }
    case "pa-metric": {
      const label = escapeHtml(attrs.label ?? "");
      const value = escapeHtml(attrs.value ?? "");
      const delta = attrs.delta ? escapeHtml(attrs.delta) : "";
      const tone = safeTone(attrs.tone, ["neutral", "positive", "warning", "critical"], "neutral");
      return `<div class="pa-metric"><div class="pa-metric-label">${label}</div><div class="pa-metric-value">${value}</div>${
        delta ? `<div class="pa-metric-delta pa-tone-${tone}">${delta}</div>` : ""
      }</div>`;
    }
    case "pa-callout": {
      const tone = safeTone(attrs.tone, ["info", "success", "warning", "danger"], "info");
      const title = attrs.title ? `<div class="pa-callout-title">${escapeHtml(attrs.title)}</div>` : "";
      return `<aside class="pa-callout pa-callout-${tone}">${title}<div class="pa-callout-body">${sanitizedInnerHtml}</div></aside>`;
    }
    case "pa-bar-chart": {
      const title = attrs.title ? `<div class="pa-bar-chart-title">${escapeHtml(attrs.title)}</div>` : "";
      return `<section class="pa-bar-chart">${title}${sanitizedInnerHtml}</section>`;
    }
    case "pa-bar": {
      const label = escapeHtml(attrs.label ?? "");
      const num = Number(attrs.percent ?? attrs.value ?? 0);
      const pct = Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : 0;
      const display = escapeHtml(attrs.display ?? `${pct}%`);
      return `<div class="pa-bar-row"><div class="pa-bar-label">${label}</div><div class="pa-bar-track"><div class="pa-bar-fill" style="width:${pct}%"></div></div><div class="pa-bar-val">${display}</div></div>`;
    }
    case "pa-timeline": {
      const title = attrs.title ? `<div class="pa-timeline-title">${escapeHtml(attrs.title)}</div>` : "";
      return `<section class="pa-timeline">${title}${sanitizedInnerHtml}</section>`;
    }
    case "pa-milestone": {
      const date = escapeHtml(attrs.date ?? "");
      const title = escapeHtml(attrs.title ?? "");
      const status = safeTone(attrs.status, ["done", "active", "planned"], "planned");
      const badgeTone = status === "done" ? "success" : status === "active" ? "info" : "neutral";
      return `<div class="pa-milestone"><div class="pa-milestone-head"><span class="pa-milestone-date">${date}</span><span class="pa-milestone-title">${title}</span><span class="pa-badge pa-badge-${badgeTone}">${status}</span></div>${
        sanitizedInnerHtml ? `<div class="pa-milestone-body">${sanitizedInnerHtml}</div>` : ""
      }</div>`;
    }
    case "pa-badge": {
      const tone = safeTone(attrs.tone, ["neutral", "info", "success", "warning", "danger"], "neutral");
      return `<span class="pa-badge pa-badge-${tone}">${sanitizedInnerHtml}</span>`;
    }
    default:
      return null;
  }
}
