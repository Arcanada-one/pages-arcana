import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { parse, parseFragment } from "parse5";
import { exportJWK, generateKeyPair, SignJWT, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";
import { SHELL_SCRIPT } from "../src/renderer/shell.js";
import { FRAME_THEME_SCRIPT, PLATFORM_THEME_SCRIPT } from "../src/sanitizer/components.js";
import { buildLandingHtml } from "../src/api/landing.js";

const ORIGIN = "https://arcanada.page";
const OWNER = "shell-owner";
const SANDBOX = "allow-scripts allow-popups allow-popups-to-escape-sandbox";
const TITLE = `Weekly <b>"numbers"</b> & 'notes'`;
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const hashOf = (text: string) => `'sha256-${crypto.createHash("sha256").update(text, "utf8").digest("base64")}'`;
const sandboxOf = (csp: unknown) => /(?:^|; )sandbox ([^;]*)/.exec(String(csp))?.[1];

function elements(node: any, tag: string, out: any[] = []): any[] {
  if (node?.tagName === tag) out.push(node);
  for (const child of node?.childNodes ?? []) elements(child, tag, out);
  if (node?.content) elements(node.content, tag, out);
  return out;
}
const attr = (el: any, name: string): string | undefined => el.attrs.find((a: any) => a.name === name)?.value;
const text = (el: any): string => (el.childNodes ?? []).map((c: any) => c.value ?? text(c)).join("");

describe("viewer shell and framed document of a shared page", () => {
  let privateKey: KeyLike;
  let tmp: string;
  let store: PagesStore;
  let api: ReturnType<typeof createApiApp>;
  let renderer: ReturnType<typeof createRendererApp>;
  let cache: RenderCache;
  let purged: string[];
  let config: ReturnType<typeof loadConfig>;

  beforeEach(async () => {
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const localJwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "shell", alg: "EdDSA" }] };
    purged = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      purged.push(...(JSON.parse(init.body) as { files: string[] }).files);
      return new Response("{}", { status: 200 });
    });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pages-shell-"));
    config = loadConfig({
      DATA_DIR: tmp,
      API_ORIGIN: ORIGIN,
      RENDERER_ORIGIN: ORIGIN,
      PILOT_ALLOWED_SUBJECTS: OWNER,
      PAID_CUSTOM_FOOTER_SUBJECTS: OWNER,
      CACHE_PURGE_HOOK_URL: "https://api.cloudflare.com/client/v4/zones/abc/purge_cache",
      PURGE_MIN_INTERVAL_MS: "0"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    cache = new RenderCache(10);
    api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    renderer = createRendererApp({ config, store, verifier, metrics, cache });
  });

  afterEach(async () => {
    await api.close();
    await renderer.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  async function authorization() {
    const token = await new SignJWT({ sub: OWNER, scope: "pages:read pages:write pages:share" })
      .setProtectedHeader({ alg: "EdDSA", kid: "shell" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    return { authorization: `Bearer ${token}` };
  }

  async function call(method: "POST" | "PUT" | "DELETE", url: string, payload?: object): Promise<any> {
    const res = await api.inject({ method, url, headers: await authorization(), ...(payload ? { payload } : {}) });
    expect(res.statusCode, `${method} ${url}: ${res.body}`).toBeLessThan(300);
    return res.json();
  }

  async function sharedPage(html = `<p>Unique body sentence of the author.</p><p><a href="#far">Far</a></p><p id="far">x</p>`) {
    const { id } = await call("POST", "/api/v1/pages", { title: TITLE, html, css: "p{color:red}" });
    const { shortCode } = await call("POST", `/api/v1/pages/${id}/share`, { visibility: "unlisted" });
    return { id: id as string, code: shortCode as string };
  }

  const get = (url: string, headers: Record<string, string> = {}) => renderer.inject({ method: "GET", url, headers });

  it("gives the shell its own strict policy, pinned to the script and the style it carries", async () => {
    const { code } = await sharedPage();
    const res = await get(`/${code}`);
    expect(res.statusCode).toBe(200);
    const doc = parse(res.body);
    const [script, ...moreScripts] = elements(doc, "script");
    const [style, ...moreStyles] = elements(doc, "style");
    expect([moreScripts, moreStyles]).toEqual([[], []]);
    expect(String(res.headers["content-security-policy"]).split("; ").sort()).toEqual(
      [
        "default-src 'none'",
        `script-src ${hashOf(text(script))}`,
        `style-src ${hashOf(text(style))}`,
        "frame-src 'self'",
        "connect-src 'none'",
        "img-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        "object-src 'none'",
        "frame-ancestors 'none'"
      ].sort()
    );
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-robots-tag"]).toBe("noindex, nofollow");
    // the frame fills the visible window; browsers without dvh use the line before it
    expect(res.body).toContain("height:100vh;height:100dvh;");
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.body).not.toMatch(/\sstyle=|\son[a-z]+=/i);
  });

  it("puts only the escaped title, description and preview image of the author into the shell", async () => {
    const { code } = await sharedPage();
    const shell = (await get(`/${code}`)).body;
    const frame = (await get(`/${code}?frame=1`)).body;
    expect(shell).not.toContain("<b>");
    expect(shell).not.toContain("color:red");
    expect(shell.split("Unique body sentence").length - 1).toBe(3); // description, og:description, twitter:description
    expect(attr(elements(parse(shell), "iframe")[0], "title")).toBe(TITLE);
    // title and preview tags are the same in both documents
    const tags = (html: string) => /<title>[\s\S]*<meta name="twitter:image"[^>]*>/.exec(html)?.[0];
    expect(tags(shell)).toBeTruthy();
    expect(tags(shell)).toBe(tags(frame));
  });

  it("keeps the strict headers for every other answer", async () => {
    const { id, code } = await sharedPage();
    const strict = (res: Awaited<ReturnType<typeof get>>, label: string) => {
      const csp = String(res.headers["content-security-policy"]);
      expect(sandboxOf(csp), label).toBe(SANDBOX);
      expect(csp, label).toContain("frame-ancestors 'none'");
      expect(csp, label).toContain(`script-src ${hashOf(PLATFORM_THEME_SCRIPT)}`);
      expect(res.headers["x-frame-options"], label).toBe("DENY");
    };
    for (const query of [
      "?frame", "?frame=", "?frame=0", "?frame=2", "?frame=11", "?frame=1&", "?frame=1&x=1", "?x=1&frame=1",
      "?frame=1&frame=1", "?frame=%31", "?FRAME=1", "?utm_source=mail"
    ]) {
      const res = await get(`/${code}${query}`);
      expect(res.statusCode, query).toBe(302);
      expect(res.headers.location, query).toBe(`/${code}`);
      expect(res.headers["cache-control"], query).toBe("no-store");
      strict(res, query);
    }
    // another spelling of the same path is sent to the one spelling that can be purged
    const spelled = `/%${code.charCodeAt(0).toString(16)}${code.slice(1)}`;
    for (const url of [spelled, `${spelled}?frame=1`]) {
      const res = await get(url);
      expect([res.statusCode, res.headers.location], url).toEqual([302, `/${code}`]);
      strict(res, url);
    }
    for (const url of ["/ZZZZZZZZ", "/ZZZZZZZZ?frame=1", "/bad", "/bad?frame=1", "/none/such", "/health", "/health?frame=1", `/p/${id}`]) {
      strict(await get(url), url);
    }
    // an error on the route of the shell and the frame
    vi.spyOn(store, "incrementViewCount").mockImplementation(() => {
      throw new Error("x");
    });
    const failed = await get(`/${code}`);
    expect(failed.statusCode).toBe(500);
    strict(failed, "500 shell");
    cache.clear();
    vi.spyOn(store, "listAssetsForPage").mockImplementation(() => {
      throw new Error("x");
    });
    const failedFrame = await get(`/${code}?frame=1`);
    expect(failedFrame.statusCode).toBe(500);
    strict(failedFrame, "500 frame");
  });

  it("sandboxes the author's document in the header of the frame answer", async () => {
    const { code } = await sharedPage();
    const res = await get(`/${code}?frame=1`);
    expect(res.statusCode).toBe(200);
    const csp = String(res.headers["content-security-policy"]);
    expect(sandboxOf(csp)).toBe(SANDBOX);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain(`script-src ${hashOf(FRAME_THEME_SCRIPT)};`);
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.body).toContain("Unique body sentence");
    expect(elements(parse(res.body), "script").map(text)).toEqual([FRAME_THEME_SCRIPT]);
  });

  it("sandboxes the author's document in the attribute of every iframe of the shell", async () => {
    const { code } = await sharedPage();
    const doc = parse((await get(`/${code}`)).body);
    const inTemplate = elements(elements(doc, "template")[0], "iframe");
    const withoutScripts = elements(parseFragment(text(elements(doc, "noscript")[0]) || ""), "iframe");
    const frames = [...inTemplate, ...withoutScripts, ...elements(elements(doc, "noscript")[0], "iframe")];
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
      expect(attr(frame, "sandbox")).toBe(SANDBOX);
      expect(attr(frame, "src")).toBe(`/${code}?frame=1`);
    }
    expect(SHELL_SCRIPT).not.toMatch(/sandbox/i);
  });

  it("a revocation closes both addresses and tells the edge to forget both", async () => {
    const { id, code } = await sharedPage();
    const both = [`/${code}`, `/${code}?frame=1`];
    for (const url of both) expect((await get(url)).statusCode).toBe(200);
    purged = [];
    await call("POST", `/api/v1/pages/${id}/revoke`);
    expect(purged).toEqual(expect.arrayContaining(both.map((u) => ORIGIN + u)));
    for (const url of both) {
      const res = await get(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.headers["cache-control"], url).toBe("no-store");
    }
  });

  it("every other change of a page purges both addresses too", async () => {
    const steps: Array<[string, (id: string) => Promise<unknown>]> = [
      ["update", (id) => call("PUT", `/api/v1/pages/${id}`, { html: "<p>new</p>" })],
      ["asset", (id) => call("POST", `/api/v1/pages/${id}/assets`, { filename: "a.png", contentBase64: PNG_1X1 })],
      ["footer", () => call("PUT", "/api/v1/account/settings", { customFooterText: "Mine" })],
      ["new link", (id) => call("POST", `/api/v1/pages/${id}/share`, { visibility: "unlisted", rotateToken: true })],
      ["private", (id) => call("POST", `/api/v1/pages/${id}/share`, { visibility: "private" })],
      ["delete", (id) => call("DELETE", `/api/v1/pages/${id}`)]
    ];
    for (const [name, step] of steps) {
      const { id, code } = await sharedPage();
      purged = [];
      await step(id);
      expect(purged, name).toEqual(expect.arrayContaining([`${ORIGIN}/${code}`, `${ORIGIN}/${code}?frame=1`]));
    }
  });

  it("counts one visit once and caches the two documents apart", async () => {
    const { id, code } = await sharedPage();
    const visitor = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0" };
    const shell = await get(`/${code}`, visitor);
    const frame = await get(`/${code}?frame=1`, visitor);
    expect(store.getPageById(id)!.viewCount).toBe(1);
    await get(`/${code}`, visitor);
    await get(`/${code}?frame=1`, visitor);
    await get(`/${code}?from=mail`, visitor);
    expect(store.getPageById(id)!.viewCount).toBe(2);

    expect(cache.size()).toBe(2);
    expect(shell.headers.etag).toBeTruthy();
    expect(shell.headers.etag).not.toBe(frame.headers.etag);
    // answers from the cache are the same documents
    expect((await get(`/${code}`)).body).toBe(shell.body);
    expect((await get(`/${code}?frame=1`)).body).toBe(frame.body);
    // HEAD carries the headers of the document it stands for
    for (const [url, res] of [[`/${code}`, shell], [`/${code}?frame=1`, frame]] as const) {
      const head = await renderer.inject({ method: "HEAD", url });
      expect(head.headers["content-security-policy"]).toBe(res.headers["content-security-policy"]);
      expect(head.headers.etag).toBe(res.headers.etag);
      expect(head.body).toBe("");
    }
  });

  it("leaves the private preview as one document with the script it had", async () => {
    const { id } = await sharedPage();
    const res = await renderer.inject({ method: "GET", url: `/p/${id}`, headers: await authorization() });
    expect(res.statusCode).toBe(200);
    expect(elements(parse(res.body), "script").map(text)).toEqual([PLATFORM_THEME_SCRIPT]);
    expect(res.headers["content-security-policy"]).toContain(`script-src ${hashOf(PLATFORM_THEME_SCRIPT)}`);
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.body).not.toContain("<iframe");
    expect(res.body).not.toContain("pa-print-link");
    expect(res.body).toContain('href="#far"');
  });

  it("offers the frame address for printing, on screen and on the printed shell", async () => {
    const { code } = await sharedPage();
    const link = elements(parse((await get(`/${code}?frame=1`)).body), "a").find((a) => attr(a, "class") === "pa-print-link");
    expect(attr(link, "href")).toBe(`/${code}?frame=1`);
    expect(attr(link, "target")).toBe("_blank");
    const shell = (await get(`/${code}`)).body;
    const notice = elements(parse(shell), "p").find((p) => attr(p, "class") === "print");
    expect(text(notice)).toContain(`${ORIGIN}/${code}?frame=1`);
    expect(shell).toMatch(/@media print\{[\s\S]*iframe,noscript\{display:none\}[\s\S]*\.print\{display:block\}/);
  });

  it("opens in-page links of the author at the shared address, not at the frame address", async () => {
    const { code } = await sharedPage();
    const link = elements(parse((await get(`/${code}?frame=1`)).body), "a").find((a) => text(a) === "Far");
    expect(attr(link, "href")).toBe(`/${code}#far`);
    expect(attr(link, "target")).toBe("_blank");
  });

  it("shows a program that fetches the address where the text is", async () => {
    const { code } = await sharedPage();
    const doc = parse((await get(`/${code}`)).body);
    const url = `${ORIGIN}/${code}?frame=1`;
    const alternate = elements(doc, "link").find((l) => attr(l, "rel") === "alternate");
    expect(attr(alternate, "href")).toBe(url);
    const noscript = elements(doc, "noscript")[0];
    const inner = noscript.childNodes.some((n: any) => n.tagName) ? noscript : parseFragment(text(noscript));
    const link = elements(inner, "a")[0];
    expect(attr(link, "href")).toBe(url);
    expect(text(link)).toBe("Open the full text of this page");
    expect((await get(new URL(url).pathname + new URL(url).search)).body).toContain("Unique body sentence");
    expect(fs.readFileSync(new URL("../docs/agent-guidance/README.md", import.meta.url), "utf8")).toContain("?frame=1");
  });

  it("describes the two documents in the architecture page and on the landing in every language", () => {
    const overview = fs.readFileSync(new URL("../docs/architecture/overview.md", import.meta.url), "utf8");
    expect(overview).toContain("X-Frame-Options: SAMEORIGIN");
    expect(overview).toContain("?frame=1");
    for (const [lang, words] of [["en", "viewer shell"], ["ru", "оболочк"], ["zh-Hans", "外壳"]] as const) {
      expect(buildLandingHtml(config, lang).toLowerCase().split(words).length - 1, lang).toBe(2);
    }
  });
});

/** Smallest window the shell script needs; events are fired by hand. */
function runShell(opts: { stored?: string | null; dark?: boolean; hash?: string; blocked?: boolean }) {
  const listeners: Record<string, (e: any) => void> = {};
  const sent: Array<[unknown, unknown]> = [];
  const replaced: string[] = [];
  const data = new Map<string, string>();
  const keys = new Set<string>();
  if (typeof opts.stored === "string") data.set("pages_arcana_theme", opts.stored);
  const frameWindow = {
    postMessage: (m: unknown, target: unknown) => sent.push([m, target]),
    location: { replace: (u: string) => replaced.push(u) }
  };
  const attrs: Record<string, string> = { src: "/AbCdEf12?frame=1" };
  const frame: any = {
    name: "",
    contentWindow: frameWindow,
    getAttribute: (n: string) => attrs[n],
    setAttribute: (n: string, v: string) => void (attrs[n] = v),
    addEventListener: (n: string, fn: (e: any) => void) => void (listeners[`frame:${n}`] = fn),
    focus: () => void (frame.focused = true)
  };
  const body = { appendChild: (el: any) => void (body.name = el.name), name: "" };
  const storage = {
    getItem: (k: string) => (keys.add(k), data.get(k) ?? null),
    setItem: (k: string, v: string) => void (keys.add(k), data.set(k, v))
  };
  const location = { hash: opts.hash ?? "" };
  const window: any = {
    location,
    matchMedia: () => ({ matches: Boolean(opts.dark) }),
    addEventListener: (n: string, fn: (e: any) => void) => void (listeners[n] = fn)
  };
  Object.defineProperty(window, "localStorage", {
    get() {
      if (opts.blocked) throw new Error("SecurityError");
      return storage;
    }
  });
  const document = {
    documentElement: { className: "" },
    activeElement: body,
    body,
    querySelector: () => ({ content: { firstElementChild: frame } }),
    importNode: (el: unknown) => el
  };
  runInNewContext(SHELL_SCRIPT, { window, document });
  return { listeners, sent, replaced, data, keys, frame, frameWindow, attrs, body, location, root: document.documentElement };
}

function runFrame(opts: { framed: boolean; name?: string; dark?: boolean }) {
  const sent: Array<[unknown, unknown]> = [];
  const listeners: Record<string, (e: any) => void> = {};
  const radio = () => ({ checked: false, change: () => {}, addEventListener(_n: string, fn: () => void) { this.change = fn; } });
  const light = radio();
  const dark = radio();
  const parent = { postMessage: (m: unknown, target: unknown) => sent.push([m, target]) };
  const window: any = {
    name: opts.name ?? "",
    location: { origin: ORIGIN },
    matchMedia: () => ({ matches: Boolean(opts.dark) }),
    addEventListener: (n: string, fn: (e: any) => void) => void (listeners[n] = fn)
  };
  window.parent = opts.framed ? parent : window;
  const root = { className: "" };
  const document = { documentElement: root, getElementById: (id: string) => (id === "pa-theme-light" ? light : dark) };
  runInNewContext(FRAME_THEME_SCRIPT, { window, document });
  const theme = () => (dark.checked === light.checked ? "broken" : dark.checked ? "dark" : "light");
  return { sent, listeners, light, dark, parent, window, root, theme };
}

const REFUSED = ["blue", "", "Dark", "dark ", "<img src=x>", 1, 700, true, null, undefined, ["dark"], { theme: "dark" }];

describe("messages between the shell and the framed document", () => {
  it("the shell stores the system theme on the first visit and hands it over before the frame loads", () => {
    for (const dark of [true, false]) {
      const s = runShell({ dark });
      const word = dark ? "dark" : "light";
      expect(s.data.get("pages_arcana_theme")).toBe(word);
      expect(s.body.name).toBe(word);
      expect(s.root.className).toBe(word);
    }
    const kept = runShell({ stored: "light", dark: true });
    expect([kept.body.name, kept.data.get("pages_arcana_theme")]).toEqual(["light", "light"]);
  });

  it("the shell uses one storage key and takes only the two words out of it", () => {
    const s = runShell({ stored: '"><script>', dark: true });
    expect(s.body.name).toBe("dark");
    expect(s.root.className).toBe("dark");
    expect([...s.keys]).toEqual(["pages_arcana_theme"]);
    for (const value of REFUSED) s.listeners.storage!({ key: "pages_arcana_theme", newValue: value });
    s.listeners.storage!({ key: "other", newValue: "light" });
    expect(s.sent).toEqual([]);
    s.listeners.storage!({ key: "pages_arcana_theme", newValue: "light" });
    expect(s.sent).toEqual([["light", "*"]]);
  });

  it("the shell accepts only the two words, and only from the window of its frame", () => {
    const s = runShell({ stored: "light" });
    for (const source of [null, undefined, {}, { ...s.frameWindow }]) s.listeners.message!({ source, data: "dark" });
    for (const data of REFUSED) s.listeners.message!({ source: s.frameWindow, data });
    expect([s.data.get("pages_arcana_theme"), s.root.className]).toEqual(["light", "light"]);
    expect([...s.data.keys()]).toEqual(["pages_arcana_theme"]);
    expect([s.attrs.src, s.replaced]).toEqual(["/AbCdEf12?frame=1", []]);
    s.listeners.message!({ source: s.frameWindow, data: "dark" });
    expect([s.data.get("pages_arcana_theme"), s.root.className]).toEqual(["dark", "dark"]);
    expect(s.sent).toEqual([]);
  });

  it("the shell passes on a place only of plain characters and at most 128 of them", () => {
    const passed = ["#s5", "#A_b-9", `#${"a".repeat(128)}`];
    const refused = ["", "#", `#${"a".repeat(129)}`, "#a b", "#a%20b", "#a.b", "#:~:text=x", "#a&frame=2", "#<img>", "#a\n", "#ä"];
    for (const hash of passed) expect(runShell({ hash }).attrs.src, hash).toBe(`/AbCdEf12?frame=1${hash}`);
    for (const hash of refused) expect(runShell({ hash }).attrs.src, hash).toBe("/AbCdEf12?frame=1");
    const s = runShell({});
    s.location.hash = "#s7";
    s.listeners.hashchange!({});
    s.location.hash = "#a.b";
    s.listeners.hashchange!({});
    expect(s.replaced).toEqual(["/AbCdEf12?frame=1#s7"]);
  });

  it("the shell catches up with a change made while the frame was loading or the page was frozen", () => {
    const s = runShell({ stored: "light" });
    s.listeners["frame:load"]!({});
    expect(s.sent).toEqual([]);
    expect(s.frame.focused).toBe(true);
    s.listeners.message!({ source: s.frameWindow, data: "dark" });
    s.listeners["frame:load"]!({});
    expect(s.sent).toEqual([["dark", "*"]]);
    s.data.set("pages_arcana_theme", "light");
    s.listeners.pageshow!({ persisted: false });
    expect(s.sent).toHaveLength(1);
    s.listeners.pageshow!({ persisted: true });
    expect(s.sent).toEqual([["dark", "*"], ["light", "*"]]);
  });

  it("the shell works with storage blocked", () => {
    const s = runShell({ blocked: true, dark: true });
    expect(s.body.name).toBe("dark");
    s.listeners.message!({ source: s.frameWindow, data: "light" });
    expect(s.root.className).toBe("light");
  });

  it("the frame accepts only the two words, only from its parent and only from this origin", () => {
    const f = runFrame({ framed: true, name: "light" });
    f.listeners.message!({ source: f.parent, origin: "https://elsewhere.example", data: "dark" });
    f.listeners.message!({ source: f.parent, origin: "null", data: "dark" });
    f.listeners.message!({ source: f.window, origin: ORIGIN, data: "dark" });
    f.listeners.message!({ source: null, origin: ORIGIN, data: "dark" });
    for (const data of REFUSED) f.listeners.message!({ source: f.parent, origin: ORIGIN, data });
    expect(f.theme()).toBe("light");
    f.listeners.message!({ source: f.parent, origin: ORIGIN, data: "dark" });
    expect(f.theme()).toBe("dark");
    expect(f.sent).toEqual([]);
  });

  it("the frame starts with the word of the shell and reports a click to this origin only", () => {
    const f = runFrame({ framed: true, name: "dark", dark: false });
    expect(f.theme()).toBe("dark");
    expect(f.root.className).toBe("pa-framed");
    f.dark.checked = false;
    f.light.checked = true;
    f.light.change();
    expect(f.sent).toEqual([["light", ORIGIN]]);
    expect(runFrame({ framed: true, name: "blue", dark: true }).theme()).toBe("dark");
  });

  it("the frame address opened on its own follows the system and talks to nobody", () => {
    const f = runFrame({ framed: false, name: "light", dark: true });
    expect(f.theme()).toBe("dark");
    expect(f.listeners).toEqual({});
    expect(f.root.className).toBe("");
    expect(FRAME_THEME_SCRIPT).not.toContain("Storage");
  });
});
