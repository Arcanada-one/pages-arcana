import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { escapeHtml, renderCuratedComponent } from "./components.js";
import { sanitizeInlineStyle } from "./css-sanitizer.js";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type TextNode = DefaultTreeAdapterTypes.TextNode;

/** Subtree-dropped active/dangerous tags (content discarded completely). */
const DROP_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "base",
  "meta",
  "link",
  "noscript",
  "template",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
  "portal"
]);

/** Safe static HTML5 presentation tags. */
const ALLOWED_HTML_TAGS = new Set([
  "div",
  "span",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "nav",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "blockquote",
  "pre",
  "code",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "small",
  "sub",
  "sup",
  "mark",
  "abbr",
  "time",
  "figure",
  "figcaption",
  "details",
  "summary",
  "progress",
  "meter",
  "a",
  "img"
]);

const CURATED_COMPONENT_TAGS = new Set([
  "pa-kpi-grid",
  "pa-metric",
  "pa-callout",
  "pa-bar-chart",
  "pa-bar",
  "pa-timeline",
  "pa-milestone",
  "pa-badge"
]);

const VOID_TAGS = new Set(["br", "hr", "img", "col"]);

const SAFE_GLOBAL_ATTRS = new Set([
  "class",
  "id",
  "title",
  "dir",
  "lang",
  "aria-label",
  "aria-hidden",
  "colspan",
  "rowspan",
  "scope",
  "open",
  "value",
  "min",
  "max",
  "datetime",
  "alt",
  "width",
  "height"
]);

export interface AssetUrlResolver {
  /** Resolves asset://<id> or assets/<filename> to a revocation-bound renderer path, or null if unknown. */
  resolve(src: string): string | null;
}

export interface SanitizedHtmlResult {
  html: string;
  strippedElements: number;
  strippedAttributes: number;
}

function sanitizeHref(raw: string, fragmentBase: string): string | null {
  const trimmed = raw.replace(/[\u0000-\u0020\u007f]/g, "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#")) return `${fragmentBase}${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function isTextNode(node: Node): node is TextNode {
  return node.nodeName === "#text";
}

export function sanitizeHtml(
  rawHtml: string,
  assetResolver: AssetUrlResolver,
  /** Path put in front of `#place` links, so that they open the shared address and not the frame address. */
  fragmentBase = ""
): SanitizedHtmlResult {
  const fragment = parseFragment(rawHtml);
  let strippedElements = 0;
  let strippedAttributes = 0;

  function renderChildren(nodes: Node[]): string {
    return nodes.map((n) => renderNode(n)).join("");
  }

  function renderNode(node: Node): string {
    if (isTextNode(node)) {
      return escapeHtml(node.value);
    }
    if (!isElement(node)) {
      // Strip comments and unknown node types
      return "";
    }

    const tag = node.tagName.toLowerCase();

    if (DROP_SUBTREE_TAGS.has(tag)) {
      strippedElements++;
      return "";
    }

    if (CURATED_COMPONENT_TAGS.has(tag)) {
      const attrsMap: Record<string, string> = {};
      for (const a of node.attrs) {
        const name = a.name.toLowerCase();
        if (name.startsWith("on")) {
          strippedAttributes++;
          continue;
        }
        attrsMap[name] = a.value;
      }
      const inner = renderChildren(node.childNodes ?? []);
      return renderCuratedComponent(tag, attrsMap, inner) ?? "";
    }

    if (!ALLOWED_HTML_TAGS.has(tag)) {
      strippedElements++;
      // Unknown benign wrapper tags: unwrap sanitized children safely
      return renderChildren(node.childNodes ?? []);
    }

    const safeAttrs: string[] = [];
    let isAnchor = tag === "a";

    for (const a of node.attrs) {
      const name = a.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction" || name === "xlink:href") {
        strippedAttributes++;
        continue;
      }

      if (tag === "a" && name === "href") {
        const safe = sanitizeHref(a.value, fragmentBase);
        if (safe) {
          safeAttrs.push(`href="${escapeHtml(safe)}"`);
        } else {
          strippedAttributes++;
        }
        continue;
      }

      if (tag === "img" && name === "src") {
        const resolved = assetResolver.resolve(a.value.trim());
        if (resolved) {
          safeAttrs.push(`src="${escapeHtml(resolved)}"`);
        } else {
          strippedAttributes++;
        }
        continue;
      }

      if (name === "style") {
        const cleaned = sanitizeInlineStyle(a.value);
        if (cleaned) {
          safeAttrs.push(`style="${escapeHtml(cleaned)}"`);
        } else {
          strippedAttributes++;
        }
        continue;
      }

      if (name === "class") {
        // PA-SEC-03: the pa- prefix is reserved for platform UI.
        const kept = a.value.split(/\s+/).filter((c) => c && !/^pa-/i.test(c));
        if (kept.length) {
          safeAttrs.push(`class="${escapeHtml(kept.join(" "))}"`);
        } else {
          strippedAttributes++;
        }
        continue;
      }

      if (SAFE_GLOBAL_ATTRS.has(name)) {
        if (name === "id" && (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(a.value) || /^pa-/i.test(a.value))) {
          strippedAttributes++;
          continue;
        }
        if ((name === "width" || name === "height") && !/^\d{1,4}$/.test(a.value.trim())) {
          strippedAttributes++;
          continue;
        }
        safeAttrs.push(`${name}="${escapeHtml(a.value)}"`);
      } else {
        strippedAttributes++;
      }
    }

    if (isAnchor) {
      safeAttrs.push(`rel="noopener noreferrer nofollow"`);
      safeAttrs.push(`target="_blank"`);
    }
    if (tag === "img") {
      safeAttrs.push(`loading="lazy"`);
      safeAttrs.push(`decoding="async"`);
    }

    const attrStr = safeAttrs.length > 0 ? ` ${safeAttrs.join(" ")}` : "";
    if (VOID_TAGS.has(tag)) {
      return `<${tag}${attrStr}>`;
    }

    const children = renderChildren(node.childNodes ?? []);
    return `<${tag}${attrStr}>${children}</${tag}>`;
  }

  const html = renderChildren(fragment.childNodes ?? []);
  return { html, strippedElements, strippedAttributes };
}
