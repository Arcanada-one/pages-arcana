import crypto from "node:crypto";

/**
 * Viewer shell of a shared page. `/<code>` answers with this small platform document and shows the
 * author's page in a frame at `/<code>?frame=1`. The framed document has an opaque origin and no
 * storage, so the shell keeps the light/dark choice for it.
 *
 * The shell runs on the site origin. From the author it receives only the title, the description and
 * the preview image address, all escaped by the caller.
 */

/** Sandbox of the author's document: the header of the frame answer and the iframe attribute carry the same words. */
export const SANDBOX_TOKENS = "allow-scripts allow-popups allow-popups-to-escape-sandbox";

const sha256Source = (text: string): string =>
  `sha256-${crypto.createHash("sha256").update(text, "utf8").digest("base64")}`;

/**
 * - Reads and writes one storage key and takes only the two words "light" and "dark" out of it.
 * - The first word travels in the frame's name, which the framed script reads before the first paint;
 *   later changes travel as messages.
 * - Accepts messages only from the frame's own window, and only the two words.
 * - Passes on a fragment of the outer address only when it is made of [A-Za-z0-9_-], at most 128 characters.
 */
export const SHELL_SCRIPT = `(function(){
"use strict";
var K="pages_arcana_theme";
var f=document.importNode(document.querySelector("template").content.firstElementChild,true);
var base=f.getAttribute("src");
function known(v){return v==="light"||v==="dark";}
function load(){try{return window.localStorage.getItem(K);}catch(_e){return null;}}
function save(v){try{window.localStorage.setItem(K,v);}catch(_e){}}
function place(){return /^#[A-Za-z0-9_-]{1,128}$/.test(window.location.hash)?window.location.hash:"";}
function paint(){document.documentElement.className=t;}
function send(){f.contentWindow.postMessage(t,"*");}
function take(v){if(known(v)&&v!==t){t=v;paint();send();}}
var t=load();
if(!known(t)){
  t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
  save(t);
}
paint();
f.name=t;
f.setAttribute("src",base+place());
f.addEventListener("load",function(){
  if(t!==f.name)send();
  if(document.activeElement===document.body)f.focus();
});
window.addEventListener("message",function(e){
  if(e.source!==f.contentWindow||!known(e.data))return;
  t=e.data;paint();save(t);
});
window.addEventListener("storage",function(e){if(e.key===K)take(e.newValue);});
window.addEventListener("pageshow",function(e){if(e.persisted)take(load());});
window.addEventListener("hashchange",function(){if(place())f.contentWindow.location.replace(base+place());});
document.body.appendChild(f);
})();`;

export const SHELL_STYLES = `
html{background:#f8fafc;color:#1e293b;color-scheme:light}
html.dark{background:#0b0f17;color:#dbe4f0;color-scheme:dark}
body{margin:0;font:16px/1.5 system-ui,sans-serif}
iframe{display:block;width:100%;height:100vh;height:100dvh;border:0}
p{margin:0;padding:12px 16px}
.print{display:none}
@media print{
html,html.dark{background:#fff;color:#000;color-scheme:light}
iframe,noscript{display:none}
.print{display:block}
}
`.trim();

export const SHELL_CSP = [
  "default-src 'none'",
  `script-src '${sha256Source(SHELL_SCRIPT)}'`,
  `style-src '${sha256Source(SHELL_STYLES)}'`,
  "frame-src 'self'",
  "connect-src 'none'",
  "img-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'"
].join("; ");

export interface ShellOptions {
  /** Escaped page title. */
  safeTitle: string;
  /** Title and preview tags, already escaped; the framed document carries the same ones. */
  headTags: string;
  /** Path of the framed document on this origin. */
  framePath: string;
  /** Absolute address of the framed document, for programs, for printing and for visitors without scripts. */
  frameUrl: string;
}

export function renderShell(opts: ShellOptions): string {
  const frame = `<iframe sandbox="${SANDBOX_TOKENS}" src="${opts.framePath}" title="${opts.safeTitle}"></iframe>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex, nofollow">
  ${opts.headTags}
  <link rel="alternate" type="text/html" href="${opts.frameUrl}">
  <style>${SHELL_STYLES}</style>
</head>
<body>
  <template>${frame}</template>
  <noscript><p><a href="${opts.frameUrl}">Open the full text of this page</a></p>${frame}</noscript>
  <p class="print">To print this page, open <a href="${opts.frameUrl}">${opts.frameUrl}</a> and print it from there.</p>
  <script>${SHELL_SCRIPT}</script>
</body>
</html>`;
}
