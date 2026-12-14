import { describe, expect, it } from "vitest";
import { sanitizeCss, sanitizeInlineStyle, unescapeCss } from "../src/sanitizer/css-sanitizer.js";

// PA-SEC-04: CSS escapes are resolved by the browser before a name is interpreted, so the
// sanitizer must decide on the resolved name. Every spelling below is generated, for every
// blocked name, and must be refused exactly like the plain spelling.
const hex = (ch: string) => ch.codePointAt(0)!.toString(16);
function spellings(name: string): string[] {
  const chars = [...name];
  const out = new Set<string>([
    name,
    name.toUpperCase(),
    `\\${hex(chars[0]!)} ${chars.slice(1).join("")}`,
    `\\${hex(chars[0]!).padStart(6, "0")}${chars.slice(1).join("")}`,
    `\\${hex(chars[0]!).toUpperCase()} ${chars.slice(1).join("").toUpperCase()}`,
    chars.map((c) => `\\${hex(c)} `).join(""),
    chars.map((c, i) => (i % 2 === 1 && /[^0-9a-f]/i.test(c) ? `\\${c}` : c)).join("")
  ]);
  return [...out];
}

const BLOCKED_FUNCTIONS = ["url", "image", "image-set", "cross-fade", "element", "paint", "src"];
const BLOCKED_AT_RULES = ["import", "font-face", "namespace", "page", "property"];
const MARK = "example.invalid";

describe("PA-SEC-04 CSS escapes do not bypass the sanitizer", () => {
  it("resolves CSS escapes the way the CSS Syntax specification does", () => {
    expect(unescapeCss("\\75rl")).toBe("url");
    expect(unescapeCss("\\000075rl")).toBe("url");
    expect(unescapeCss("\\55 RL")).toBe("URL");
    expect(unescapeCss("u\\r\\l")).toBe("url");
  });

  it("refuses every spelling of a blocked function in values, custom properties and inline styles", () => {
    for (const fn of BLOCKED_FUNCTIONS) {
      for (const s of spellings(fn)) {
        const call = `${s}("https://${MARK}/x")`;
        for (const css of [`a{background:${call}}`, `a{--v:${call}}`, `a{background:${call} 1x}`]) {
          expect(sanitizeCss(css).css, css).not.toContain(MARK);
        }
        expect(sanitizeInlineStyle(`background:${call}`), call).not.toContain(MARK);
      }
    }
  });

  it("refuses every spelling of an at-rule outside the allowlist", () => {
    for (const rule of BLOCKED_AT_RULES) {
      for (const s of spellings(rule)) {
        const css = `@${s} "https://${MARK}/x.css";@${s}{font-family:z;src:local(${MARK})}a{color:red}`;
        const out = sanitizeCss(css).css;
        expect(out, css).not.toContain(MARK);
        expect(out, css).toContain("a{color:red}");
      }
    }
  });

  it("keeps allowed CSS unchanged", () => {
    const css =
      "@media (min-width:600px){a{color:red}}@supports (display:grid){b{display:grid}}" +
      "@keyframes k{from{opacity:0}to{opacity:1}}c{background:linear-gradient(red,blue);--gap:4px;margin:var(--gap)}";
    const result = sanitizeCss(css);
    expect(result.strippedRules).toBe(0);
    expect(result.css).toBe(css);
  });
});
