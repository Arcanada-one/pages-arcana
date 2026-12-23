/**
 * External stylesheet served at /landing.css (strict CSP: style-src 'self', zero unsafe-inline).
 * Follows Arcanada's void/violet/mint developer-platform design system with WCAG AA contrast
 * in both light and dark themes, responsive desktop + mobile layout, and zero-FOUC theme tokens.
 */
export function buildLandingCss(): string {
  return `/* Pages Arcana — Developer Platform Landing Stylesheet */
:root {
  color-scheme: dark light;
  --font-sans: "IBM Plex Sans", "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
  --font-mono: "IBM Plex Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  /* Dark theme (default before media/data-theme override) */
  --bg-page: #070812;
  --bg-subtle: #0e1022;
  --bg-surface: #12152a;
  --bg-surface-2: #181c36;
  --bg-code: #0a0c19;
  --bg-header: rgba(7, 8, 18, 0.86);

  --border-subtle: rgba(148, 163, 184, 0.16);
  --border-default: rgba(148, 163, 184, 0.24);
  --border-strong: rgba(167, 139, 250, 0.42);

  --text-primary: #f8fafc;
  --text-secondary: #cbd5e1;
  --text-muted: #94a3b8;

  --accent: #8b5cf6;
  --accent-strong: #7c3aed;
  --accent-text: #c4b5fd;
  --accent-soft: rgba(139, 92, 246, 0.14);
  --accent-border: rgba(139, 92, 246, 0.36);

  --mint: #34d399;
  --mint-soft: rgba(16, 185, 129, 0.14);
  --mint-border: rgba(52, 211, 153, 0.32);

  --link: #a5b4fc;
  --link-hover: #c7d2fe;

  --btn-primary-bg: #7c3aed;
  --btn-primary-hover: #6d28d9;
  --btn-primary-text: #ffffff;

  --btn-secondary-bg: #181c36;
  --btn-secondary-hover: #222748;
  --btn-secondary-border: rgba(148, 163, 184, 0.3);
  --btn-secondary-text: #e2e8f0;

  /* Calm, understated neutral decline button (never loud red) */
  --btn-decline-bg: #1e2438;
  --btn-decline-hover: #29314a;
  --btn-decline-border: rgba(148, 163, 184, 0.34);
  --btn-decline-text: #cbd5e1;

  /* Calm, understated disclosure card */
  --disclosure-bg: #101324;
  --disclosure-border: rgba(148, 163, 184, 0.28);
  --disclosure-accent: #94a3b8;
  --disclosure-heading: #e2e8f0;
  --disclosure-text: #cbd5e1;

  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 12px 32px rgba(0, 0, 0, 0.35);
  --focus-ring: #a78bfa;

  --hero-glow: radial-gradient(ellipse 68% 45% at 50% -10%, rgba(124, 58, 237, 0.22), transparent 72%);
}

@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) {
    color-scheme: light;
    --bg-page: #f7f7fb;
    --bg-subtle: #efeff6;
    --bg-surface: #ffffff;
    --bg-surface-2: #f3f4f8;
    --bg-code: #0f172a;
    --bg-header: rgba(247, 247, 251, 0.88);

    --border-subtle: rgba(15, 23, 42, 0.1);
    --border-default: rgba(15, 23, 42, 0.16);
    --border-strong: rgba(109, 40, 217, 0.35);

    --text-primary: #0f172a;
    --text-secondary: #334155;
    --text-muted: #475569;

    --accent: #6d28d9;
    --accent-strong: #5b21b6;
    --accent-text: #5b21b6;
    --accent-soft: rgba(109, 40, 217, 0.08);
    --accent-border: rgba(109, 40, 217, 0.24);

    --mint: #047857;
    --mint-soft: rgba(5, 150, 105, 0.1);
    --mint-border: rgba(4, 120, 87, 0.26);

    --link: #4f46e5;
    --link-hover: #3730a3;

    --btn-primary-bg: #6d28d9;
    --btn-primary-hover: #5b21b6;
    --btn-primary-text: #ffffff;

    --btn-secondary-bg: #ffffff;
    --btn-secondary-hover: #f1f5f9;
    --btn-secondary-border: rgba(15, 23, 42, 0.2);
    --btn-secondary-text: #0f172a;

    --btn-decline-bg: #f1f5f9;
    --btn-decline-hover: #e2e8f0;
    --btn-decline-border: #cbd5e1;
    --btn-decline-text: #334155;

    --disclosure-bg: #f8fafc;
    --disclosure-border: #cbd5e1;
    --disclosure-accent: #64748b;
    --disclosure-heading: #1e293b;
    --disclosure-text: #334155;

    --shadow-sm: 0 1px 3px rgba(15, 23, 42, 0.06);
    --shadow-md: 0 10px 28px rgba(15, 23, 42, 0.08);
    --focus-ring: #5b21b6;

    --hero-glow: radial-gradient(ellipse 68% 45% at 50% -10%, rgba(109, 40, 217, 0.1), transparent 72%);
  }
}

:root[data-theme="light"] {
  color-scheme: light;
  --bg-page: #f7f7fb;
  --bg-subtle: #efeff6;
  --bg-surface: #ffffff;
  --bg-surface-2: #f3f4f8;
  --bg-code: #0f172a;
  --bg-header: rgba(247, 247, 251, 0.88);

  --border-subtle: rgba(15, 23, 42, 0.1);
  --border-default: rgba(15, 23, 42, 0.16);
  --border-strong: rgba(109, 40, 217, 0.35);

  --text-primary: #0f172a;
  --text-secondary: #334155;
  --text-muted: #475569;

  --accent: #6d28d9;
  --accent-strong: #5b21b6;
  --accent-text: #5b21b6;
  --accent-soft: rgba(109, 40, 217, 0.08);
  --accent-border: rgba(109, 40, 217, 0.24);

  --mint: #047857;
  --mint-soft: rgba(5, 150, 105, 0.1);
  --mint-border: rgba(4, 120, 87, 0.26);

  --link: #4f46e5;
  --link-hover: #3730a3;

  --btn-primary-bg: #6d28d9;
  --btn-primary-hover: #5b21b6;
  --btn-primary-text: #ffffff;

  --btn-secondary-bg: #ffffff;
  --btn-secondary-hover: #f1f5f9;
  --btn-secondary-border: rgba(15, 23, 42, 0.2);
  --btn-secondary-text: #0f172a;

  --btn-decline-bg: #f1f5f9;
  --btn-decline-hover: #e2e8f0;
  --btn-decline-border: #cbd5e1;
  --btn-decline-text: #334155;

  --disclosure-bg: #f8fafc;
  --disclosure-border: #cbd5e1;
  --disclosure-accent: #64748b;
  --disclosure-heading: #1e293b;
  --disclosure-text: #334155;

  --shadow-sm: 0 1px 3px rgba(15, 23, 42, 0.06);
  --shadow-md: 0 10px 28px rgba(15, 23, 42, 0.08);
  --focus-ring: #5b21b6;

  --hero-glow: radial-gradient(ellipse 68% 45% at 50% -10%, rgba(109, 40, 217, 0.1), transparent 72%);
}

:root[data-theme="dark"] {
  color-scheme: dark;
}

*, *::before, *::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
  font-family: var(--font-sans);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-page);
  background-image: var(--hero-glow);
  background-repeat: no-repeat;
  color: var(--text-secondary);
  line-height: 1.6;
}

a {
  color: var(--link);
  text-decoration: none;
}

a:hover {
  color: var(--link-hover);
  text-decoration: underline;
}

a:focus-visible,
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

code, pre {
  font-family: var(--font-mono);
}

.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
  padding: 10px 16px;
  z-index: 1000;
  font-weight: 600;
}

.skip-link:focus {
  left: 12px;
  top: 12px;
  border-radius: 8px;
}

.container {
  width: 100%;
  max-width: 1120px;
  margin-inline: auto;
  padding-inline: 24px;
}

/* Sticky Top Header */
.site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: var(--bg-header);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border-subtle);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 64px;
  padding-block: 10px;
  flex-wrap: wrap;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--text-primary);
  font-weight: 700;
  font-size: 16px;
  letter-spacing: -0.01em;
  text-decoration: none;
}

.brand-link:hover {
  color: var(--text-primary);
  text-decoration: none;
}

.brand-mark {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 2px 10px rgba(124, 58, 237, 0.32);
}

.primary-nav {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.primary-nav a {
  color: var(--text-secondary);
  font-size: 14px;
  font-weight: 500;
  padding: 6px 11px;
  border-radius: 8px;
  text-decoration: none;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.primary-nav a:hover {
  background: var(--bg-surface-2);
  color: var(--text-primary);
  text-decoration: none;
}

.header-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.lang-switch {
  display: inline-flex;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-default);
  background: var(--bg-surface);
}

.lang-switch a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 38px;
  min-height: 36px;
  padding: 6px 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
  text-decoration: none;
  border-right: 1px solid var(--border-subtle);
}

.lang-switch a:last-child {
  border-right: none;
}

.lang-switch a:hover {
  background: var(--bg-surface-2);
  color: var(--text-primary);
  text-decoration: none;
}

.lang-switch a[aria-current="page"] {
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.theme-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-default);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.theme-toggle:hover {
  background: var(--bg-surface-2);
}

/* Main Layout */
main {
  flex: 1 0 auto;
}

.section {
  padding-block: 64px;
  scroll-margin-top: 76px;
}

.section-tight {
  padding-block: 44px;
}

.section-header {
  max-width: 720px;
  margin-bottom: 32px;
}

.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--accent-text);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
  padding: 4px 12px;
  border-radius: 999px;
  margin-bottom: 14px;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--mint);
  display: inline-block;
}

h1, h2, h3, h4 {
  color: var(--text-primary);
  line-height: 1.22;
  letter-spacing: -0.02em;
  margin-top: 0;
}

h1 {
  font-size: clamp(32px, 4.4vw, 48px);
  font-weight: 700;
  margin-bottom: 16px;
}

h2 {
  font-size: clamp(24px, 3vw, 32px);
  font-weight: 700;
  margin-bottom: 12px;
}

h3 {
  font-size: 17px;
  font-weight: 600;
  margin-bottom: 8px;
}

.lead {
  font-size: clamp(16px, 1.8vw, 18px);
  line-height: 1.65;
  color: var(--text-secondary);
  margin: 0 0 24px;
  max-width: 68ch;
}

.section-desc {
  font-size: 15px;
  color: var(--text-secondary);
  margin: 0;
}

/* Hero Section */
.hero {
  padding-top: 56px;
  padding-bottom: 52px;
  border-bottom: 1px solid var(--border-subtle);
}

.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 36px;
  align-items: center;
}

.hero-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 42px;
  padding: 10px 18px;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn:hover {
  text-decoration: none;
}

.btn-primary {
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.btn-primary:hover {
  background: var(--btn-primary-hover);
  color: var(--btn-primary-text);
}

.btn-secondary {
  background: var(--btn-secondary-bg);
  border-color: var(--btn-secondary-border);
  color: var(--btn-secondary-text);
}

.btn-secondary:hover {
  background: var(--btn-secondary-hover);
  color: var(--btn-secondary-text);
}

/* Architectural Flow Visual */
.arch-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: 14px;
  padding: 22px;
  box-shadow: var(--shadow-md);
}

.arch-card-label {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
  margin: 0 0 16px;
}

.arch-flow {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.arch-node {
  background: var(--bg-subtle);
  border: 1px solid var(--border-default);
  border-radius: 10px;
  padding: 14px 16px;
}

.arch-node-isolated {
  border-color: var(--mint-border);
  background: linear-gradient(135deg, var(--bg-subtle), var(--mint-soft));
}

.arch-node-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}

.arch-node-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary);
}

.arch-node-host {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--accent-text);
  background: var(--accent-soft);
  padding: 2px 8px;
  border-radius: 6px;
}

.arch-node-isolated .arch-node-host {
  color: var(--mint);
  background: var(--mint-soft);
}

.arch-node-desc {
  font-size: 13px;
  color: var(--text-muted);
  margin: 0;
}

.arch-arrow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 16px;
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--text-muted);
}

/* 4 Archetypes Grid */
.archetypes-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 20px;
  box-shadow: var(--shadow-sm);
}

.archetype-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.card-icon {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
  color: var(--accent-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.archetype-card p {
  margin: 0;
  font-size: 14px;
  color: var(--text-secondary);
  flex: 1;
}

.code-chip {
  display: inline-block;
  align-self: flex-start;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  padding: 2px 8px;
  border-radius: 6px;
}

/* How to Use Tabs & Code Blocks */
.section-alt {
  background: var(--bg-subtle);
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
}

.tabs-bar {
  display: inline-flex;
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  margin-bottom: 24px;
  flex-wrap: wrap;
}

.tab-btn {
  min-height: 38px;
  padding: 8px 16px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.tab-btn:hover {
  color: var(--text-primary);
  background: var(--bg-surface-2);
}

.tab-btn[aria-selected="true"] {
  background: var(--btn-primary-bg);
  color: var(--btn-primary-text);
}

.tab-panel[hidden] {
  display: none;
}

.guide-intro {
  font-size: 15px;
  color: var(--text-secondary);
  margin: 0 0 20px;
  max-width: 74ch;
}

.code-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.code-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.code-card-full {
  grid-column: 1 / -1;
}

.code-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-2);
  flex-wrap: wrap;
}

.code-card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.code-card-tag {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--accent-text);
}

.code-block {
  margin: 0;
  padding: 16px;
  background: var(--bg-code);
  color: #e2e8f0;
  font-size: 12.5px;
  line-height: 1.55;
  overflow-x: auto;
  flex: 1;
}

/* Curated Zero-JS Components */
.components-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 24px;
}

.component-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.component-tag {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--accent-text);
}

.component-card p {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary);
  flex: 1;
}

.component-attrs {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text-muted);
}

/* Pure-CSS Component Preview Strip */
.preview-strip {
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: 12px;
  padding: 18px 20px;
}

.preview-strip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.preview-label {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.preview-pill {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--mint);
  background: var(--mint-soft);
  border: 1px solid var(--mint-border);
  padding: 2px 8px;
  border-radius: 999px;
}

.preview-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.demo-metric {
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: 9px;
  padding: 12px 14px;
}

.demo-metric-label {
  font-size: 12px;
  color: var(--text-muted);
  display: block;
  margin-bottom: 4px;
}

.demo-metric-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  font-family: var(--font-mono);
}

.demo-metric-delta {
  font-size: 12px;
  font-weight: 600;
  color: var(--mint);
  margin-left: 8px;
}

/* Security & Pilot Quotas */
.security-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 20px;
  align-items: start;
}

.security-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.security-item {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  padding: 18px;
}

.security-item h3 {
  font-size: 15px;
  margin-bottom: 6px;
}

.security-item p {
  margin: 0;
  font-size: 13.5px;
  color: var(--text-secondary);
}

.limits-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: 12px;
  padding: 20px;
}

.limits-card h3 {
  margin-bottom: 14px;
  font-size: 16px;
}

.limits-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.limits-list li {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 14px;
}

.limits-list li:last-child {
  padding-bottom: 0;
  border-bottom: none;
}

.limit-value {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  text-align: right;
}

/* Calm, Understated No-Privacy / Analytics Disclosure */
.disclosure-section {
  padding-top: 24px;
  padding-bottom: 64px;
}

.disclosure {
  background: var(--disclosure-bg);
  border: 1px solid var(--disclosure-border);
  border-left: 3px solid var(--disclosure-accent);
  border-radius: 12px;
  padding: 22px 24px;
}

.disclosure h2 {
  font-size: 18px;
  color: var(--disclosure-heading);
  margin-bottom: 10px;
}

.disclosure p {
  font-size: 14px;
  line-height: 1.65;
  color: var(--disclosure-text);
  margin: 0 0 16px;
  max-width: 82ch;
}

.disclosure-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.btn-decline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 8px 15px;
  border-radius: 8px;
  background: var(--btn-decline-bg);
  border: 1px solid var(--btn-decline-border);
  color: var(--btn-decline-text);
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn-decline:hover {
  background: var(--btn-decline-hover);
  color: var(--text-primary);
  text-decoration: none;
}

/* Standalone Full-Width Site Footer (outside <main>) */
.site-footer {
  margin-top: auto;
  background: var(--bg-subtle);
  border-top: 1px solid var(--border-default);
  padding-block: 44px 36px;
}

.footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: 32px;
}

.footer-col h3 {
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
  margin-bottom: 12px;
}

.footer-brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 10px;
}

.footer-tagline {
  font-size: 13.5px;
  color: var(--text-secondary);
  margin: 0 0 14px;
  max-width: 36ch;
}

.footer-slogan {
  font-size: 13px;
  font-style: italic;
  color: var(--text-muted);
  margin: 0;
}

.footer-links {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
}

.footer-links a {
  color: var(--text-secondary);
}

.footer-links a:hover {
  color: var(--text-primary);
}

.footer-status-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  padding: 4px 10px;
  border-radius: 999px;
  margin-bottom: 10px;
}

.footer-note {
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-muted);
  margin: 0 0 10px;
}

.footer-decline-link {
  font-size: 13px;
  color: var(--text-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.footer-decline-link:hover {
  color: var(--text-primary);
}

/* Analytics consent: sticks to the bottom edge without covering the end of the page */
.consent-panel {
  position: sticky;
  bottom: 0;
  z-index: 60;
  max-height: 70vh;
  overflow-y: auto;
  background: var(--bg-surface);
  border-top: 1px solid var(--border-strong);
  box-shadow: var(--shadow-md);
  padding-block: 14px;
}

.consent-panel[hidden],
.consent-settings[hidden],
.consent-error[hidden] {
  display: none;
}

.consent-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 24px;
}

.consent-text {
  flex: 1 1 420px;
  min-width: 0;
}

.consent-text h2 {
  font-size: 15px;
  margin: 0 0 4px;
}

.consent-text p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-secondary);
}

.consent-text .consent-error {
  margin-top: 6px;
  font-weight: 700;
  color: var(--text-primary);
}

.consent-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

/* Accept and reject carry the same weight on purpose. */
.consent-btn {
  min-height: 44px;
  padding: 9px 16px;
  border-radius: 8px;
  background: var(--btn-secondary-bg);
  border: 1px solid var(--btn-secondary-border);
  color: var(--btn-secondary-text);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.consent-btn:hover {
  background: var(--btn-secondary-hover);
}

.consent-settings {
  display: block;
  min-height: 32px;
  margin-top: 8px;
  padding: 0;
  background: none;
  border: 0;
  font: inherit;
  font-size: 13px;
  color: var(--text-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.consent-settings:hover {
  color: var(--text-primary);
}

/* Responsive Breakpoints */
@media (max-width: 960px) {
  .hero-grid,
  .security-grid,
  .footer-grid {
    grid-template-columns: 1fr;
  }

  .archetypes-grid,
  .components-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .code-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .container {
    padding-inline: 16px;
  }

  .section {
    padding-block: 44px;
  }

  .hero {
    padding-top: 32px;
    padding-bottom: 36px;
  }

  .primary-nav {
    order: 3;
    width: 100%;
    padding-top: 6px;
    border-top: 1px solid var(--border-subtle);
  }

  .archetypes-grid,
  .components-grid,
  .security-list,
  .preview-grid {
    grid-template-columns: 1fr;
  }
}
`;
}
