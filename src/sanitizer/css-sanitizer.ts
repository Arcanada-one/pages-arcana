import * as csstree from "css-tree";

const FORBIDDEN_AT_RULES = new Set(["import", "charset", "namespace", "font-face"]);
const FORBIDDEN_PROPERTIES = new Set(["behavior", "-moz-binding"]);

export interface SanitizedCssResult {
  css: string;
  strippedRules: number;
}

export function sanitizeCss(rawCss: string): SanitizedCssResult {
  if (!rawCss.trim()) {
    return { css: "", strippedRules: 0 };
  }

  let strippedRules = 0;

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(rawCss, {
      parseAtrulePrelude: true,
      parseRulePrelude: true,
      parseValue: true
    });
  } catch {
    // Fail closed on unparseable CSS rather than passing raw bytes through
    return { css: "", strippedRules: 1 };
  }

  csstree.walk(ast, {
    enter(node, item, list) {
      if (!list || !item) return;

      if (node.type === "Atrule" && typeof node.name === "string") {
        const name = node.name.toLowerCase();
        if (FORBIDDEN_AT_RULES.has(name)) {
          list.remove(item);
          strippedRules++;
          return;
        }
      }

      if (node.type === "Declaration" && typeof node.property === "string" && node.value) {
        const prop = node.property.toLowerCase();
        if (FORBIDDEN_PROPERTIES.has(prop)) {
          list.remove(item);
          strippedRules++;
          return;
        }
        const generated = csstree.generate(node.value).toLowerCase();
        // Block all url(...), expression(...), javascript:, data:, vbscript: in CSS values
        // to eliminate third-party CSS tracking beacons and script injection vectors.
        if (
          generated.includes("url(") ||
          generated.includes("image-set(") ||
          generated.includes("expression(") ||
          generated.includes("javascript:") ||
          generated.includes("vbscript:") ||
          generated.includes("data:")
        ) {
          list.remove(item);
          strippedRules++;
          return;
        }
      }
    }
  });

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
