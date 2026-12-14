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
.pa-user { position: relative; flex: 1 0 auto; padding: 28px 24px 48px; }
.pa-root { max-width: 1080px; margin: 0 auto; }
.pa-shell-foot { width: 100%; max-width: 1128px; margin: 0 auto; padding: 0 24px 32px; }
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
.pa-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #e2e8f0; color: #1e293b; }
.pa-badge-info { background: #dbeafe; color: #1e40af; }
.pa-badge-success { background: #dcfce7; color: #166534; }
.pa-badge-warning { background: #fef3c7; color: #92400e; }
.pa-badge-danger { background: #fee2e2; color: #991b1b; }
.pa-footer { position: relative !important; z-index: 1 !important; margin-top: 32px; padding-top: 12px; border-top: 1px solid var(--pa-border); font-size: 12px; color: var(--pa-muted); display: flex; flex-direction: column; gap: 10px; }
.pa-footer-meta { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.pa-notice { background: #fff7ed; border: 1px solid #fdba74; border-left: 4px solid #c2410c; border-radius: 6px; padding: 10px 12px; color: #7c2d12; font-size: 12px; line-height: 1.5; }
.pa-notice p { margin: 0 0 6px; }
.pa-notice p:last-child { margin-bottom: 0; }
.pa-decline-link { display: inline-block; margin-top: 4px; padding: 4px 10px; border-radius: 5px; background: #991b1b; color: #ffffff !important; text-decoration: none; font-weight: 600; font-size: 12px; }
.pa-decline-link:hover { background: #7f1d1d; text-decoration: none; }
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
