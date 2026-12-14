import { describe, expect, it } from "vitest";
import { parse } from "parse5";
import { sanitizeCss, sanitizeInlineStyle } from "../src/sanitizer/css-sanitizer.js";

// PA-SEC-01: author CSS is embedded in a <style> element, so the emitted CSS must never
// contain "<" at all. Inputs are generated exhaustively from short fragments rather than
// listed by hand, so the invariant is checked for every combination, not for known inputs.
const FRAGMENTS = ["<", "</", "</sty", "</style", "</STYLE", "le>", ">", "<!--", "-->", "/", "x"];
const CONTEXTS: Array<(s: string) => string> = [
  (s) => `a{color:red}${s}`,
  (s) => `a{content:"${s}"}`,
  (s) => `a[title="${s}"]{color:red}`,
  (s) => `${s}a{color:red}`,
  (s) => `a{color:red}${s}<i>x</i>`
];

function sequences(maxLength: number): string[] {
  const out: string[] = [];
  let level = [""];
  for (let n = 1; n <= maxLength; n++) {
    level = level.flatMap((prefix) => FRAGMENTS.map((f) => prefix + f));
    out.push(...level);
  }
  return out;
}

const INPUTS = CONTEXTS.flatMap((wrap) => sequences(3).map(wrap));

function elementsOf(node: any, acc: string[] = []): string[] {
  if (node.tagName) acc.push(node.tagName);
  for (const child of node.childNodes ?? []) elementsOf(child, acc);
  if (node.content) elementsOf(node.content, acc);
  return acc;
}

describe("PA-SEC-01 CSS is embedded without leaving the style element", () => {
  it("emits no '<' for any generated input", () => {
    for (const input of INPUTS) {
      expect(sanitizeCss(input).css, input).not.toContain("<");
    }
  });

  it("emits no '<' from the inline style path", () => {
    for (const s of sequences(2)) {
      expect(sanitizeInlineStyle(`content:"${s}"`), s).not.toContain("<");
    }
  });

  it("keeps a '<' inside a CSS string as an escape with the same meaning", () => {
    expect(sanitizeCss('a{content:"1<2"}').css).toBe('a{content:"1\\3C 2"}');
  });

  it("produces a document whose only elements are the template's own", () => {
    for (const input of INPUTS) {
      const css = sanitizeCss(input).css;
      const doc = `<!doctype html><html><head><title>t</title><style>\n${css}\n</style></head><body><p>b</p></body></html>`;
      const tags = elementsOf(parse(doc)).sort();
      expect(tags, input).toEqual(["body", "head", "html", "p", "style", "title"]);
    }
  });
});
