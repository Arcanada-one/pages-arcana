import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { sanitizeHtml } from "./html-sanitizer.js";
import { sanitizeCss } from "./css-sanitizer.js";

// PA-SEC-12: content is checked when it is stored, so a page can no longer be accepted and then fail at view.
// The sanitizers recurse; past roughly 1000-3000 levels they overflow the stack. The bounds below leave a wide margin.
export const MAX_HTML_DEPTH = 256;
export const MAX_CSS_DEPTH = 64;

export class ContentValidationError extends Error {
  readonly statusCode = 400;
  constructor(
    public readonly code: "CONTENT_TOO_DEEP" | "CONTENT_UNRENDERABLE",
    message: string
  ) {
    super(message);
    this.name = "ContentValidationError";
  }
}

type Node = DefaultTreeAdapterTypes.ChildNode | DefaultTreeAdapterTypes.DocumentFragment;

/** Deepest element nesting of an HTML fragment, measured without recursion. */
export function htmlDepth(html: string): number {
  const root = parseFragment(html) as Node;
  let max = 0;
  const stack: Array<[Node, number]> = [[root, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop()!;
    if (depth > max) max = depth;
    const children = "childNodes" in node ? node.childNodes : [];
    for (const child of children) stack.push([child, depth + 1]);
    // <template> keeps its children in a separate fragment
    if ("content" in node && node.content) stack.push([node.content as Node, depth + 1]);
  }
  return max;
}

/** Deepest block / function / bracket nesting of a CSS text; strings and comments are skipped. */
export function cssDepth(css: string): number {
  let depth = 0;
  let max = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      for (i++; i < css.length && css[i] !== ch; i++) if (css[i] === "\\") i++;
      continue;
    }
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") {
      depth++;
      if (depth > max) max = depth;
    } else if ((ch === "}" || ch === ")" || ch === "]") && depth > 0) {
      depth--;
    }
  }
  return max;
}

/** Throws ContentValidationError when the page could not be rendered later. */
export function assertRenderableContent(input: { html?: string; css?: string }): void {
  if (input.html !== undefined) {
    if (htmlDepth(input.html) > MAX_HTML_DEPTH) {
      throw new ContentValidationError("CONTENT_TOO_DEEP", `HTML nesting deeper than ${MAX_HTML_DEPTH} levels`);
    }
    try {
      sanitizeHtml(input.html, { resolve: () => null });
    } catch {
      throw new ContentValidationError("CONTENT_UNRENDERABLE", "HTML could not be sanitized");
    }
  }
  if (input.css !== undefined) {
    if (cssDepth(input.css) > MAX_CSS_DEPTH) {
      throw new ContentValidationError("CONTENT_TOO_DEEP", `CSS nesting deeper than ${MAX_CSS_DEPTH} levels`);
    }
    try {
      sanitizeCss(input.css, { scope: ".pa-user" });
    } catch {
      throw new ContentValidationError("CONTENT_UNRENDERABLE", "CSS could not be sanitized");
    }
  }
}
