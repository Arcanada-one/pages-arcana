import { describe, expect, it } from "vitest";
import { parse } from "parse5";
import { sanitizeCss } from "../src/sanitizer/css-sanitizer.js";
import { sanitizeHtml } from "../src/sanitizer/html-sanitizer.js";

// PA-SEC-03: author CSS reaches only the author's container, and the pa- prefix is reserved
// for platform UI, so the platform notice and its controls cannot be restyled or imitated.
const SCOPE = ".pa-user";
const noAssets = { resolve: () => null } as unknown as Parameters<typeof sanitizeHtml>[1];

function rulesOf(css: string): string[] {
  return css.split("}").map((r) => r.trim()).filter(Boolean);
}

describe("PA-SEC-03 platform UI is outside the author's reach", () => {
  it("confines every author selector to the user container", () => {
    const selectors = [
      ".pa-footer",
      ".pa-notice p",
      "footer",
      "*",
      "a:hover",
      "div > p",
      "[class]",
      "h1,h2",
      ":is(.pa-footer,.pa-decline-link)",
      "body .pa-footer",
      "html > body footer",
      ".pa-theme-bar",
      ".pa-theme-switch .pa-theme-opt",
      "#pa-theme-dark",
      "input[name=pa-theme]"
    ];
    for (const sel of selectors) {
      const out = sanitizeCss(`${sel}{display:none}`, { scope: SCOPE }).css;
      const prelude = out.slice(0, out.indexOf("{"));
      for (const part of prelude.split(/,(?![^(]*\))/)) {
        expect(part.startsWith(SCOPE), `${sel} -> ${out}`).toBe(true);
      }
    }
  });

  it("maps html, body and :root to the container itself", () => {
    expect(sanitizeCss("body{color:red}", { scope: SCOPE }).css).toBe(".pa-user{color:red}");
    expect(sanitizeCss(":root{--x:1px}", { scope: SCOPE }).css).toBe(".pa-user{--x:1px}");
    expect(sanitizeCss("html body > p{color:red}", { scope: SCOPE }).css).toBe(".pa-user>p{color:red}");
  });

  it("scopes rules inside conditional at-rules but leaves keyframe steps alone", () => {
    const out = sanitizeCss("@media (min-width:1px){p{color:red}}@keyframes k{from{opacity:0}to{opacity:1}}", {
      scope: SCOPE
    }).css;
    expect(out).toBe("@media (min-width:1px){.pa-user p{color:red}}@keyframes k{from{opacity:0}to{opacity:1}}");
  });

  it("refuses selectors that would reach a sibling of the user container", () => {
    const selectors = [
      "body ~ footer",
      "body + footer",
      ":root ~ footer",
      "html body ~ .x",
      "body/**/~ footer",
      "body\n+ footer",
      "~ footer",
      "+ footer",
      "body ~ .pa-theme-bar",
      ":root ~ .pa-theme-bar",
      "~ .pa-theme-input"
    ];
    for (const sel of selectors) {
      const out = sanitizeCss(`${sel}{display:none}p{color:red}`, { scope: SCOPE });
      expect(out.css, sel).toBe(".pa-user p{color:red}");
      expect(out.strippedRules, sel).toBe(1);
    }
    // child and descendant relations from the container stay allowed
    expect(sanitizeCss("body > p{color:red}", { scope: SCOPE }).css).toBe(".pa-user>p{color:red}");
    expect(sanitizeCss("p ~ p{color:red}", { scope: SCOPE }).css).toBe(".pa-user p~p{color:red}");
  });

  it("does not scope when no scope is asked for", () => {
    expect(sanitizeCss("p{color:red}").css).toBe("p{color:red}");
    expect(rulesOf(sanitizeCss("a{x:1}b{y:2}").css)).toHaveLength(2);
  });

  it("drops author classes and ids that use the reserved pa- prefix", () => {
    const out = sanitizeHtml(
      '<p class="pa-notice lead PA-footer" id="pa-decline">a</p><p class="pa-x">b</p><p id="intro">c</p>',
      noAssets
    ).html;
    const tree = parse(`<body>${out}</body>`);
    const html = JSON.stringify(tree, (k, v) => (k === "parentNode" ? undefined : v));
    expect(out).toContain('class="lead"');
    expect(out).toContain('id="intro"');
    expect(html).not.toMatch(/"value":"pa-/i);
    expect(out).not.toMatch(/class="[^"]*\bpa-/i);
  });

  it("drops author attempts to spoof theme switcher inputs, labels, classes, or ids", () => {
    const out = sanitizeHtml(
      '<input type="radio" name="pa-theme" id="pa-theme-dark" checked><label class="pa-theme-opt" for="pa-theme-dark">Fake</label><nav class="pa-theme-bar" id="pa-theme-bar"><div class="pa-theme-switch">Spoof</div></nav>',
      noAssets
    ).html;
    expect(out).not.toContain("<input");
    expect(out).not.toContain("<label");
    expect(out).not.toContain("pa-theme");
  });
});
