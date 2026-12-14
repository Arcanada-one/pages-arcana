import * as csstree from "css-tree";

// PA-SEC-04: decisions are taken on the parsed tree with CSS escapes resolved, never on raw text.
const ALLOWED_AT_RULES = new Set(["media", "supports", "keyframes", "-webkit-keyframes", "container", "layer"]);
const FORBIDDEN_PROPERTIES = new Set(["behavior", "-moz-binding"]);
const FORBIDDEN_FUNCTIONS = new Set([
  "url",
  "image",
  "image-set",
  "-webkit-image-set",
  "cross-fade",
  "-webkit-cross-fade",
  "element",
  "-moz-element",
  "paint",
  "src",
  "expression"
]);
const FORBIDDEN_TEXT = [
  "url(",
  "image(",
  "image-set(",
  "cross-fade(",
  "element(",
  "paint(",
  "src(",
  "expression(",
  "javascript:",
  "vbscript:",
  "data:"
];

/** Resolves CSS escapes (CSS Syntax 4.3.7) so text can be compared as the browser reads it. */
export function unescapeCss(text: string): string {
  return text.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|([^\n\r\f0-9a-fA-F]))/g, (_m, hex?: string, ch?: string) => {
    if (hex === undefined) return ch ?? "";
    const code = parseInt(hex, 16);
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? "\ufffd" : String.fromCodePoint(code);
  });
}

function decodedName(name: string): string {
  return unescapeCss(name).toLowerCase();
}

function textIsForbidden(text: string): boolean {
  const plain = unescapeCss(text).toLowerCase().replace(/\s+/g, "");
  return FORBIDDEN_TEXT.some((needle) => plain.includes(needle));
}

function subtreeIsForbidden(node: csstree.CssNode | string | null | undefined): boolean {
  if (!node) return false;
  if (typeof node === "string") return textIsForbidden(node);
  let forbidden = false;
  csstree.walk(node, {
    enter(inner) {
      if (forbidden) return;
      if (inner.type === "Url") forbidden = true;
      else if (inner.type === "Function" && FORBIDDEN_FUNCTIONS.has(decodedName(inner.name ?? ""))) forbidden = true;
      else if (inner.type === "Raw" && typeof inner.value === "string" && textIsForbidden(inner.value)) forbidden = true;
    }
  });
  return forbidden || textIsForbidden(csstree.generate(node));
}

export interface SanitizedCssResult {
  css: string;
  strippedRules: number;
}

export interface SanitizeCssOptions {
  /** PA-SEC-03: confine every rule to this selector (the user container). */
  scope?: string;
}

const ROOT_SELECTOR_PREFIX = /^(?:(?:html|body|:root)(?![\w-])\s*)+/i;

// A selector whose first relation is a sibling combinator would select siblings of the
// container itself (platform UI), so it is refused rather than rewritten.
const SIBLING_RELATION = /^[+~]/;

function scopeSelector(selector: string, scope: string): string {
  const text = selector.trim();
  const root = ROOT_SELECTOR_PREFIX.exec(text);
  if (root) {
    const rest = text.slice(root[0].length).trim();
    if (SIBLING_RELATION.test(rest)) throw new Error("sibling of the scope");
    return rest ? `${scope} ${rest}` : scope;
  }
  if (SIBLING_RELATION.test(text)) throw new Error("sibling of the scope");
  return `${scope} ${text}`;
}

function scopeRules(ast: csstree.CssNode, scope: string): number {
  const keyframeRules = new Set<csstree.CssNode>();
  csstree.walk(ast, {
    enter(node) {
      if (node.type === "Atrule" && /keyframes$/.test(decodedName(node.name ?? "")) && node.block) {
        csstree.walk(node.block, {
          enter(inner) {
            if (inner.type === "Rule") keyframeRules.add(inner);
          }
        });
      }
    }
  });
  let stripped = 0;
  csstree.walk(ast, {
    enter(node, item, list) {
      if (node.type !== "Rule" || keyframeRules.has(node) || !node.prelude) return;
      const selectors = node.prelude.children?.toArray() ?? [];
      try {
        const scoped = selectors.map((sel) => scopeSelector(csstree.generate(sel), scope)).join(",");
        node.prelude = csstree.parse(scoped, { context: "selectorList" });
      } catch {
        if (list && item) list.remove(item);
        stripped++;
      }
    }
  });
  return stripped;
}

export function sanitizeCss(rawCss: string, options: SanitizeCssOptions = {}): SanitizedCssResult {
  if (!rawCss.trim()) {
    return { css: "", strippedRules: 0 };
  }

  let strippedRules = 0;

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(rawCss, {
      parseAtrulePrelude: true,
      parseRulePrelude: true,
      parseValue: true,
      parseCustomProperty: true
    });
  } catch {
    // Fail closed on unparseable CSS rather than passing raw bytes through
    return { css: "", strippedRules: 1 };
  }

  csstree.walk(ast, {
    enter(node, item, list) {
      if (!list || !item) return;

      if (node.type === "Atrule" && typeof node.name === "string") {
        if (!ALLOWED_AT_RULES.has(decodedName(node.name)) || subtreeIsForbidden(node.prelude)) {
          list.remove(item);
          strippedRules++;
          return;
        }
      }

      if (node.type === "Declaration" && typeof node.property === "string") {
        if (FORBIDDEN_PROPERTIES.has(decodedName(node.property)) || subtreeIsForbidden(node.value)) {
          list.remove(item);
          strippedRules++;
          return;
        }
      }
    }
  });

  if (options.scope) {
    strippedRules += scopeRules(ast, options.scope);
  }

  // PA-SEC-01: the result is embedded in a <style> element, so it must contain no "<".
  // Escape instead of deleting: "\\3C " means "<" in CSS strings, selectors and values.
  const output = csstree.generate(ast).replace(/</g, "\\3C ");
  if (output.includes("<")) {
    return { css: "", strippedRules: strippedRules + 1 };
  }

  return { css: output, strippedRules };
}

export function sanitizeInlineStyle(rawStyle: string): string {
  const wrapped = sanitizeCss(`.inline { ${rawStyle} }`);
  const match = /^\.inline\{([\s\S]*)\}$/.exec(wrapped.css.trim());
  return match?.[1]?.trim() ?? "";
}
