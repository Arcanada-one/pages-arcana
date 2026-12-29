import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as csstree from "css-tree";
import { parse } from "parse5";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";
import { CURATED_COMPONENT_STYLES, THEME_SWITCHER_STYLES } from "../src/sanitizer/components.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

/** Fixture modeled on published report https://arcanada.page/NhUN0k3J */
const REPORT_NHUN0K3J_CSS = `
.pa-root { max-width: 1240px; }
:root { --pa-bg: #f9f9f9; color-scheme: light dark; }
html, body { background: var(--pa-bg); }
@media (prefers-color-scheme: dark) {
  :root { --pa-bg: #0b0b0b; --pa-surface: #191919; --pa-border: #303030; --pa-text: #efefef; --pa-muted: #a3a3a3; }
}
.bx {
  --page: #f9f9f9; --surf: #fff; --tx: #191919; --tx2: #5f5f5f; --grid: #e4e4e4;
  --track: #e3effc; --s1: #257de0; --pos2: #1b64be; --pos1: #84b9f3; --mid: #c9c9c9;
  --neg1: #f19a8f; --neg2: #c8302f; --on-pos2: #fff; --on-pos1: #0b0b0b; --on-mid: #0b0b0b;
  background: var(--page); color: var(--tx); margin: 0 auto; max-width: 1240px;
}
@media (prefers-color-scheme: dark) {
  .bx { --page: #0b0b0b; --surf: #191919; --tx: #efefef; --tx2: #a3a3a3; --grid: #303030; --track: #1f2a38; }
}
.bx .card { background: var(--surf); border: 1px solid var(--grid); border-radius: 14px; padding: 20px; }
.bx .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.bx .kpi { background: var(--surf); border: 1px solid var(--grid); border-radius: 14px; padding: 14px; }
.bx .kpi .l, .bx .kpi .n, .bx .sub { color: var(--tx2); }
.bx .picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
.bx .pick { border: 1px solid var(--grid); border-top: 4px solid var(--pos2); border-radius: 12px; padding: 14px; }
.bx .pick.av { border-top-color: var(--neg2); }
.bx table { border-collapse: collapse; width: 100%; }
.bx th { color: var(--tx2); border-bottom: 1px solid var(--grid); background: none; }
.bx td { border-bottom: 1px solid var(--grid); }
.bx .tag { border: 1px solid var(--grid); border-radius: 6px; padding: 0 5px; color: var(--tx2); }
.bx .tr { height: 8px; background: var(--track); border-radius: 4px; overflow: hidden; }
.bx .fl { height: 100%; background: var(--s1); border-radius: 4px; }
.bx .sb { display: flex; height: 22px; border-radius: 5px; overflow: hidden; gap: 2px; }
.bx .p2 { background: var(--pos2); color: var(--on-pos2); }
.bx .p1 { background: var(--pos1); color: var(--on-pos1); }
.bx .md { background: var(--mid); color: var(--on-mid); }
.bx .lang-sw { display: inline-flex; gap: 4px; padding: 4px; border: 1px solid var(--grid); background: var(--surf); }
.bx .lang-act { background: var(--s1); color: #fff; padding: 6px 12px; }
.bx .lang-alt { color: var(--tx); padding: 6px 12px; text-decoration: none; }
`;

const REPORT_NHUN0K3J_HTML = `
<div class="bx">
  <div class="top">
    <div class="top-txt"><h1>Local OCR Benchmark</h1><p class="sub">Comparison on 6,947 pages.</p></div>
    <div class="lang-sw"><span class="lang-act">RU</span><a class="lang-alt" href="https://arcanada.page/6wNlCC3o">EN</a></div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="l">Speedup</div><div class="v">13.7x</div><div class="n">vs baseline</div></div>
  </div>
  <div class="card">
    <h2>Results</h2>
    <table>
      <thead><tr><th>Engine</th><th>Type</th><th>Bar</th><th>Mix</th></tr></thead>
      <tbody>
        <tr>
          <td><span class="tag">Docling V2</span></td>
          <td><code>scan_page</code></td>
          <td><div class="mb"><div class="tr"><div class="fl" style="width:48%"></div></div><span class="mv">48%</span></div></td>
          <td><div class="sb"><div class="md" style="width:10%">10%</div><div class="p2" style="width:58%">58%</div><div class="p1" style="width:32%">32%</div></div></td>
        </tr>
      </tbody>
    </table>
    <div class="picks">
      <div class="pick"><div class="k">Winner</div><div class="m">Hybrid</div><p>Best balance.</p></div>
      <div class="pick av"><div class="k">Legacy</div><div class="m">Slow</div><p>High defect rate.</p></div>
    </div>
  </div>
</div>
`;

function collectElements(node: any, out: any[] = []): any[] {
  if (node?.tagName) out.push(node);
  for (const child of node?.childNodes ?? []) collectElements(child, out);
  return out;
}

function getAttr(el: any, name: string): string | undefined {
  return el?.attrs?.find((a: any) => a.name === name)?.value;
}

describe("Pure-CSS Light/Dark theme switcher on rendered content pages", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  let store: PagesStore;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-theme-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "theme-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    store?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string) {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "theme-test-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  function buildPair() {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "pair-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page",
      PILOT_ALLOWED_SUBJECTS: "pilot-owner"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(100);
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache });
    return { api, renderer };
  }

  it("parses platform base and theme override stylesheets cleanly with zero syntax errors and no filter:invert hack", () => {
    for (const css of [CURATED_COMPONENT_STYLES, THEME_SWITCHER_STYLES]) {
      expect(css).not.toContain("<");
      expect(css).not.toMatch(/filter\s*:\s*invert/i);
      const parseErrors: string[] = [];
      csstree.parse(css, {
        parseAtrulePrelude: true,
        parseRulePrelude: true,
        parseValue: true,
        parseCustomProperty: true,
        onParseError(err) {
          parseErrors.push(err.message);
        }
      });
      expect(parseErrors).toEqual([]);
    }

    // Both Dark and Light sibling override rules must exist and target .pa-user-frame / .pa-user
    expect(THEME_SWITCHER_STYLES).toContain("#pa-theme-dark:checked ~ .pa-user-frame");
    expect(THEME_SWITCHER_STYLES).toContain("#pa-theme-light:checked ~ .pa-user-frame");
    expect(THEME_SWITCHER_STYLES).toMatch(/#pa-theme-dark:checked ~ \.pa-user-frame \.pa-user img\s*\{[^}]*filter:\s*none !important/);
    expect(THEME_SWITCHER_STYLES).toMatch(/#pa-theme-light:checked ~ \.pa-user-frame \.pa-user img\s*\{[^}]*filter:\s*none !important/);

    // Active switcher pill :hover rules must keep contrast (never overridden by generic .pa-theme-opt:hover)
    expect(THEME_SWITCHER_STYLES).toContain("#pa-theme-dark:checked ~ .pa-theme-bar .pa-theme-opt-dark:hover");
    expect(THEME_SWITCHER_STYLES).toContain("#pa-theme-light:checked ~ .pa-theme-bar .pa-theme-opt-light:hover");
    expect(THEME_SWITCHER_STYLES).not.toContain("#pa-theme-auto");
    // PA-16: dark/light overrides cover p/li/h* backgrounds and Fz7qsK0k callout/marked classes
    expect(THEME_SWITCHER_STYLES).toContain(".take, .ask,");
    expect(THEME_SWITCHER_STYLES).toContain("tr.marked");
    // PA-24: Xar3lsE4 tooltip, heatmap, tip-trig heading, and semantic CSS var overrides in both Dark & Light
    expect(THEME_SWITCHER_STYLES).toContain("--tip-bg: #1e293b !important;");
    expect(THEME_SWITCHER_STYLES).toContain("--tip-bg: #0f172a !important;");
    expect(THEME_SWITCHER_STYLES).toContain("--hm-hi-bg: #d6f5e3 !important;");
    expect(THEME_SWITCHER_STYLES).toContain("--hm-md-bg: #fef3c7 !important;");
    expect(THEME_SWITCHER_STYLES).toContain("--hm-lo-bg: #fde8e8 !important;");
    expect(THEME_SWITCHER_STYLES).toContain("a.tip-trig");
    expect(THEME_SWITCHER_STYLES).toContain(":is(.tip-pop, .tooltip,");
    expect(THEME_SWITCHER_STYLES).toContain(":not(span).tip");
  });

  it("renders pure-CSS theme controls on both /:shortCode and /p/:pageId for an NhUN0k3J-modeled light report with zero JS and no footer", async () => {
    const { api, renderer } = buildPair();
    const token = await mint("pilot-owner", "pages:read pages:write pages:share");

    const created = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "OCR Benchmark Report",
          archetype: "report",
          html: REPORT_NHUN0K3J_HTML,
          css: REPORT_NHUN0K3J_CSS
        }
      })
    ).json();

    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${created.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const unlistedRes = await renderer.inject({ method: "GET", url: `/${shared.shortCode}?frame=1` });
    const privateRes = await renderer.inject({
      method: "GET",
      url: `/p/${created.id}`,
      headers: { authorization: `Bearer ${token}` }
    });

    // Only the viewer shell keeps the choice; the framed document has no storage of its own
    expect(unlistedRes.body).not.toContain("localStorage");
    for (const res of [unlistedRes, privateRes]) {
      expect(res.statusCode).toBe(200);
      // Hash-pinned platform theme script CSP (zero user JS, opaque-origin sandbox without allow-same-origin)
      const csp = String(res.headers["content-security-policy"]);
      expect(csp).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+'/);
      expect(csp).toContain("sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox");
      expect(csp).not.toContain("allow-same-origin");
      expect(res.body.slice(res.body.indexOf('<div class="pa-user-frame">'))).not.toContain("<script");
      expect(res.body).not.toContain("<form");
      expect(res.body).not.toMatch(/\son[a-z]+=/i);

      // Old privacy notice wall remains removed; mandatory default Arcanada footer is rendered
      expect(res.body).not.toContain("pa-shell-foot");
      expect(res.body).not.toContain("Rendered by Pages Arcana");
      expect(res.body).not.toContain("No privacy / confidentiality");
      expect(res.body).toContain('class="pa-platform-footer"');

      // Parse DOM and verify exact structure + style order
      const doc = parse(res.body);
      const htmlEl = doc.childNodes.find((n: any) => n.tagName === "html");
      const headEl = htmlEl.childNodes.find((n: any) => n.tagName === "head");
      const bodyEl = htmlEl.childNodes.find((n: any) => n.tagName === "body");

      const styles = headEl.childNodes.filter((n: any) => n.tagName === "style");
      expect(styles).toHaveLength(3);
      const baseStyleText = styles[0].childNodes[0].value as string;
      const authorStyleText = styles[1].childNodes[0].value as string;
      const themeStyleText = styles[2].childNodes[0].value as string;

      // Style order: platform base -> author (scoped to .pa-user) -> platform theme overrides
      expect(baseStyleText).toContain(".pa-user-frame");
      expect(authorStyleText).toContain(".pa-user .bx .card");
      expect(themeStyleText).toContain("#pa-theme-dark:checked ~ .pa-user-frame");
      expect(themeStyleText).toContain("#pa-theme-light:checked ~ .pa-user-frame");
      // Author NhUN0k3J tokens overridden in platform theme style
      expect(themeStyleText).toContain("--page: #0b0f17 !important");
      expect(themeStyleText).toContain("--surf: #141923 !important");
      expect(themeStyleText).toContain("--page: #f8fafc !important");
      expect(themeStyleText).toContain("--surf: #ffffff !important");

      // Platform theme radio inputs & floating control bar sit outside .pa-user-frame as preceding siblings
      const bodyChildren = bodyEl.childNodes.filter((n: any) => n.tagName);
      expect(bodyChildren.map((el: any) => getAttr(el, "class"))).toEqual([
        "pa-theme-input",
        "pa-theme-input",
        undefined,
        "pa-theme-bar",
        "pa-user-frame",
        "pa-platform-footer"
      ]);
      expect(bodyChildren.slice(0, 2).map((el: any) => getAttr(el, "id"))).toEqual([
        "pa-theme-light",
        "pa-theme-dark"
      ]);
      expect(getAttr(bodyChildren[0], "checked")).toBe("");
      expect(getAttr(bodyChildren[1], "checked")).toBeUndefined();

      const labels = collectElements(bodyChildren[3]).filter((el) => el.tagName === "label");
      expect(labels.map((el) => getAttr(el, "for"))).toEqual([
        "pa-theme-light",
        "pa-theme-dark"
      ]);

      // Author bars/charts preserved inside .pa-user-frame
      expect(res.body).toContain('class="fl" style="width:48%"');
      expect(res.body).toContain('class="p2" style="width:58%"');
    }
  });

  it("overrides hardcoded light author styles, inline colors, and curated components while preserving images", async () => {
    const { api, renderer } = buildPair();
    const token = await mint("pilot-owner", "pages:read pages:write pages:share");

    const page = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Hardcoded Light Page",
          archetype: "infographic",
          html: `
            <div class="wrapper" style="background:#ffffff;color:#111111">
              <h1>Quarterly Metrics</h1>
              <div class="card"><p>Revenue grew 24%.</p></div>
              <table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>ARR</td><td>$1.2M</td></tr></tbody></table>
              <pre><code>SELECT 1;</code></pre>
              <figure><img src="assets/chart.png" alt="Chart"></figure>
              <pa-kpi-grid columns="2">
                <pa-metric label="Uptime" value="99.98%" delta="+0.02%" tone="positive"></pa-metric>
                <pa-metric label="Errors" value="0.01%" delta="-50%" tone="critical"></pa-metric>
              </pa-kpi-grid>
              <pa-callout tone="warning" title="Heads up">Check latency.</pa-callout>
              <pa-bar-chart title="Regions"><pa-bar label="EU" percent="72" display="72%"></pa-bar></pa-bar-chart>
              <pa-badge tone="success">Healthy</pa-badge>
            </div>
          `,
          css: `
            body { background: #ffffff; color: #111827; }
            .card { background: #f8fafc; border: 1px solid #cbd5e1; color: #0f172a; }
            th { background: #f1f5f9; color: #0f172a; }
            td { background: #ffffff; color: #334155; }
            pre, code { background: #f1f5f9; color: #0f172a; }
          `
        }
      })
    ).json();

    await api.inject({
      method: "POST",
      url: `/api/v1/pages/${page.id}/assets`,
      headers: { authorization: `Bearer ${token}` },
      payload: { filename: "chart.png", mimeType: "image/png", contentBase64: TINY_PNG.toString("base64") }
    });

    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${page.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const res = await renderer.inject({ method: "GET", url: `/${shared.shortCode}?frame=1` });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("/a/" + shared.shortCode + "/1/");
    expect(res.body).toContain('class="pa-bar-fill" style="width:72%"');
    expect(res.body).toContain("#pa-theme-dark:checked ~ .pa-user-frame > .pa-user");
    expect(res.body).toContain("#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-bar-fill { background-color: #3b82f6 !important; }");
    expect(res.body).toContain("#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-callout.pa-callout-warning { border-left-color: #fbbf24 !important; }");
    expect(res.body).toContain("#pa-theme-dark:checked ~ .pa-user-frame .pa-user .pa-badge.pa-badge-success");
  });

  it("overrides hardcoded dark-authored pages when toggled to Light while keeping original dark styles in Auto", async () => {
    const { api, renderer } = buildPair();
    const token = await mint("pilot-owner", "pages:read pages:write pages:share");

    const page = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Dark Authored Dashboard",
          archetype: "report",
          html: `
            <section class="card">
              <h1>Night Mode Ops</h1>
              <p>Systems nominal. <a href="https://arcanada.ai">Docs</a></p>
              <table><thead><tr><th>Node</th><th>State</th></tr></thead><tbody><tr><td>eu-1</td><td><code>ok</code></td></tr></tbody></table>
            </section>
          `,
          css: `
            html, body { background: #0b0b0b; color: #efefef; }
            .card { background: #18181b; border: 1px solid #27272a; color: #f4f4f5; }
            th { background: #27272a; color: #e4e4e7; }
            code { background: #111827; color: #e5e7eb; }
            a { color: #93c5fd; }
          `
        }
      })
    ).json();

    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${page.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const res = await renderer.inject({ method: "GET", url: `/${shared.shortCode}?frame=1` });
    expect(res.statusCode).toBe(200);
    // Author dark CSS remains active when #pa-theme-auto is checked by default
    expect(res.body).toContain(".pa-user,.pa-user{background:#0b0b0b;color:#efefef}");
    expect(res.body).toContain('id="pa-theme-light" checked');
    expect(res.body).not.toContain('id="pa-theme-auto"');
    // Light theme overrides come AFTER author CSS and force light canvas, surfaces, tables, code, and links
    const authorPos = res.body.indexOf(".pa-user .card{background:#18181b");
    const lightOverridePos = res.body.indexOf("#pa-theme-light:checked ~ .pa-user-frame > .pa-user");
    expect(authorPos).toBeGreaterThan(0);
    expect(lightOverridePos).toBeGreaterThan(authorPos);
    expect(res.body).toContain("background-color: #f8fafc !important;");
    expect(res.body).toContain("background-color: #ffffff !important;");
    expect(res.body).toContain("color: #0f172a !important;");
    expect(res.body).toContain("color: #1d4ed8 !important;");
  });

  it("PA-SEC-03: prevents author HTML/CSS from spoofing, hiding, or styling the theme switcher controls", async () => {
    const { api, renderer } = buildPair();
    const token = await mint("pilot-owner", "pages:read pages:write pages:share");

    const page = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Theme Spoof Attempt",
          archetype: "report",
          html: `
            <input type="radio" name="pa-theme" id="pa-theme-dark" checked>
            <label for="pa-theme-dark" class="pa-theme-opt">Fake Toggle</label>
            <nav class="pa-theme-bar" id="pa-theme-bar"><div class="pa-theme-switch">Spoof</div></nav>
            <p class="pa-theme-opt">Normal content</p>
          `,
          css: `
            .pa-theme-bar { display: none !important; visibility: hidden !important; }
            #pa-theme-dark { display: none !important; }
            body ~ .pa-theme-bar { opacity: 0 !important; }
            :root ~ .pa-theme-input { display: none !important; }
            input, label { display: none !important; }
          `
        }
      })
    ).json();

    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${page.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const res = await renderer.inject({ method: "GET", url: `/${shared.shortCode}?frame=1` });
    expect(res.statusCode).toBe(200);

    const doc = parse(res.body);
    const allInputs = collectElements(doc).filter((el) => el.tagName === "input");
    const allLabels = collectElements(doc).filter((el) => el.tagName === "label");
    expect(allInputs).toHaveLength(2);
    expect(allLabels).toHaveLength(2);

    // Nothing inside .pa-user-frame can carry pa-theme-* classes/ids or input/label tags
    const frame = collectElements(doc).find((el) => getAttr(el, "class") === "pa-user-frame");
    expect(frame).toBeDefined();
    const frameEls = collectElements(frame);
    expect(frameEls.filter((el) => el.tagName === "input" || el.tagName === "label")).toHaveLength(0);
    for (const el of frameEls) {
      const cls = getAttr(el, "class") ?? "";
      const id = getAttr(el, "id") ?? "";
      expect(cls).not.toMatch(/\bpa-theme/i);
      expect(id).not.toMatch(/^pa-/i);
    }

    // Sibling selectors from author CSS were stripped; remaining selectors are confined to .pa-user
    const head = collectElements(doc).find((el) => el.tagName === "head");
    const authorCss = head.childNodes.filter((n: any) => n.tagName === "style")[1].childNodes[0].value as string;
    expect(authorCss).not.toContain("body ~");
    expect(authorCss).not.toContain(":root ~");
    expect(authorCss).toContain(".pa-user .pa-theme-bar{");
    expect(authorCss).toContain(".pa-user #pa-theme-dark{");
    expect(authorCss).toContain(".pa-user input,.pa-user label{");
  });
});
