import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { exportJWK, generateKeyPair, type JSONWebKeySet } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { createApiApp } from "../src/api/app.js";
import { buildSiteUiScript } from "../src/api/landing.js";

interface FakeElement {
  attrs: Record<string, string>;
  listeners: Record<string, Array<(ev: Record<string, unknown>) => void>>;
  textContent: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: (ev: Record<string, unknown>) => void): void;
  querySelector(selector: string): FakeElement | null;
  querySelectorAll(selector: string): FakeElement[];
}

function makeElement(attrs: Record<string, string> = {}): FakeElement {
  const el: FakeElement = {
    attrs: { ...attrs },
    listeners: {},
    textContent: "",
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(el.attrs, name) ? el.attrs[name]! : null;
    },
    setAttribute(name: string, value: string) {
      el.attrs[name] = String(value);
    },
    removeAttribute(name: string) {
      delete el.attrs[name];
    },
    addEventListener(type: string, fn: (ev: Record<string, unknown>) => void) {
      if (!el.listeners[type]) el.listeners[type] = [];
      el.listeners[type]!.push(fn);
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    }
  };
  return el;
}

function runSiteUiHarness(opts: {
  pathname: string;
  search?: string;
  hash?: string;
  extraLangSwitches?: Array<{ lang: string; href: string }>;
}) {
  const storage = new Map<string, string>();
  const winListeners: Record<string, Array<() => void>> = {};
  const locationObj = {
    pathname: opts.pathname,
    search: opts.search ?? "",
    hash: opts.hash ?? ""
  };

  const rootEl = makeElement({ lang: "en" });
  const rootStyle: Record<string, string> = {};
  const documentElement = Object.assign(rootEl, { style: rootStyle });

  const themeText = makeElement();
  const themeIcon = makeElement();
  const themeBtn = makeElement({
    "data-theme-toggle": "",
    "data-label-light": "Light",
    "data-label-dark": "Dark",
    "aria-pressed": "false"
  });
  themeBtn.querySelector = (sel: string) => {
    if (sel === "[data-theme-text]") return themeText;
    if (sel === "[data-theme-icon]") return themeIcon;
    return null;
  };

  const langSpecs = opts.extraLangSwitches ?? [
    { lang: "en", href: "/en/" },
    { lang: "ru", href: "/ru/" },
    { lang: "zh-Hans", href: "/zh-Hans/" }
  ];
  const langLinks = langSpecs.map((spec) =>
    makeElement({ "data-lang-switch": spec.lang, href: spec.href })
  );

  const doc = {
    readyState: "complete",
    documentElement,
    addEventListener() {},
    querySelector(sel: string) {
      if (sel === "[data-theme-toggle]") return themeBtn;
      return null;
    },
    querySelectorAll(sel: string) {
      if (sel === "[data-lang-switch]") return langLinks;
      return [];
    }
  };

  const win = {
    location: locationObj,
    addEventListener(type: string, fn: () => void) {
      (winListeners[type] ||= []).push(fn);
    },
    localStorage: {
      getItem(k: string) {
        return storage.has(k) ? storage.get(k)! : null;
      },
      setItem(k: string, v: string) {
        storage.set(k, String(v));
      }
    },
    matchMedia() {
      return { matches: false, addEventListener() {} };
    }
  };

  const ctx = vm.createContext({ window: win, document: doc });
  vm.runInContext(buildSiteUiScript(), ctx);

  function clickLang(lang: string, type = "click") {
    const link = langLinks.find((el) => el.getAttribute("data-lang-switch") === lang);
    if (!link) throw new Error(`No link for lang=${lang}`);
    for (const fn of link.listeners[type] ?? []) fn({ currentTarget: link });
    return link.getAttribute("href");
  }

  function clickTheme() {
    for (const fn of themeBtn.listeners.click ?? []) fn({ currentTarget: themeBtn });
  }

  function changeHash(hash: string) {
    locationObj.hash = hash;
    for (const fn of winListeners.hashchange ?? []) fn();
  }

  const hrefs = () => langLinks.map((el) => el.getAttribute("href"));

  return { locationObj, storage, documentElement, hrefs, clickLang, clickTheme, changeHash };
}

describe("Pages Arcana URL preservation across language and theme switches", () => {
  let tmpDir: string;
  let localJwks: JSONWebKeySet;
  let store: PagesStore;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-url-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "url-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    store?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("keeps the route, query and fragment in every language link, including new-tab navigation", () => {
    const query = "?token=tok_123&returnTo=%2Fworkspace%3Ftab%3D2";
    const h = runSiteUiHarness({ pathname: "/en/docs/guide", search: query, hash: "#how-to-use" });
    const expected = (hash: string) => ["en", "ru", "zh-Hans"].map((l) => `/${l}/docs/guide${query}${hash}`);
    expect(h.hrefs()).toEqual(expected("#how-to-use"));
    h.changeHash("#next");
    expect(h.hrefs()).toEqual(expected("#next"));
    h.locationObj.hash = "#silent";
    expect(h.clickLang("ru", "auxclick")).toBe(`/ru/docs/guide${query}#silent`);
    h.locationObj.hash = "#last";
    expect(h.clickLang("zh-Hans")).toBe(`/zh-Hans/docs/guide${query}#last`);
    expect(h.storage.get("pages_arcana_lang")).toBe("zh-Hans");
  });

  it("never alters the address on theme toggle", () => {
    const h = runSiteUiHarness({ pathname: "/en/", search: "?token=confirm_42", hash: "#security" });
    h.clickTheme();
    expect(h.documentElement.getAttribute("data-theme")).toBe("light");
    expect(h.locationObj).toEqual({ pathname: "/en/", search: "?token=confirm_42", hash: "#security" });
  });

  it("fails closed on hostile language values, path prefixes, control characters and oversized queries", () => {
    const hostile = ["//evil.com", "https://evil.com", "/\\evil.com"];
    const h = runSiteUiHarness({
      pathname: "/en/",
      search: "?token=1",
      extraLangSwitches: hostile.map((v) => ({ lang: v, href: v }))
    });
    for (const bad of hostile) expect(h.clickLang(bad)).toBe(bad);
    expect(h.storage.has("pages_arcana_lang")).toBe(false);

    for (const pathname of ["/en//evil.com", "/en/\\evil.com"]) {
      expect(runSiteUiHarness({ pathname, search: "?ok=1" }).clickLang("ru")).toBe("/ru/?ok=1");
    }
    expect(runSiteUiHarness({ pathname: "/en/", search: "?a=1\r\nb", hash: "#ok\r\nevil" }).clickLang("ru")).toBe("/ru/");
    expect(runSiteUiHarness({ pathname: "/en/", search: `?${"a".repeat(2049)}` }).clickLang("ru")).toBe("/ru/");
    expect(runSiteUiHarness({ pathname: "/en/", search: `?${"a".repeat(2048)}` }).clickLang("ru")).toBe(`/ru/?${"a".repeat(2048)}`);
  });

  const makeApi = () => {
    const config = loadConfig({
      DATA_DIR: fs.mkdtempSync(path.join(tmpDir, "api-url-")),
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://render.arcanada.page",
      DECLINE_REDIRECT_URL: "https://www.google.com/"
    });
    store?.close();
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    return createApiApp({ config, store, verifier, metrics: new PilotMetrics() });
  };

  // Raw socket: the request target reaches the server exactly as written. A Unix socket, not
  // loopback TCP, so that runners with egress filtering can run it.
  const rawGet = (socketPath: string, target: string) =>
    new Promise<{ status: number; location: string | undefined }>((resolve, reject) => {
      const socket = net.connect(socketPath, () => {
        socket.write(Buffer.from(`GET ${target} HTTP/1.1\r\nHost: arcanada.page\r\nConnection: close\r\n\r\n`, "latin1"));
      });
      let data = "";
      socket.on("data", (chunk) => (data += chunk.toString("latin1")));
      socket.on("error", reject);
      socket.on("close", () =>
        resolve({ status: Number(data.split(" ")[1]), location: /^location: (.*)$/im.exec(data)?.[1]?.trim() })
      );
    });

  it("keeps redirects on this origin, drops unsafe queries and never sends a query to another origin", async () => {
    const api = makeApi();
    const sock = path.join(tmpDir, "api.sock");
    await api.listen({ path: sock });
    try {
      for (const target of ["//evil.com", "//evil.com/x?a=1", "/\\evil.com", "http://evil.com/?a=1", "/en//evil.com"]) {
        const { location } = await rawGet(sock, target);
        if (location !== undefined) expect(location, target).toMatch(/^\/(?![/\\])/);
      }
      expect((await rawGet(sock, "/?next=//evil.com")).location).toBe("/en/?next=//evil.com");
      expect(await rawGet(sock, "/en?a=\xff")).toEqual({ status: 400, location: undefined });
      expect((await rawGet(sock, "/en?a=%FF%20")).location).toBe("/en/?a=%FF%20");
      expect((await rawGet(sock, `/en?${"a".repeat(2048)}`)).location).toBe(`/en/?${"a".repeat(2048)}`);
      expect((await rawGet(sock, `/en?${"a".repeat(2049)}`)).location).toBe("/en/");
      const decline = await rawGet(sock, "/decline?token=abc");
      expect(decline.location).toBe("https://www.google.com/");
    } finally {
      await api.close();
    }
  });

  it("serves landing pages whose body and canonical links do not depend on the query", async () => {
    const api = makeApi();
    for (const route of ["/en/", "/ru/", "/zh-Hans/"]) {
      const plain = await api.inject({ method: "GET", url: route });
      const tokened = await api.inject({ method: "GET", url: `${route}?token=abc123` });
      expect(tokened.body).toBe(plain.body);
      expect(tokened.body).not.toContain("abc123");
    }
  });

  it("preserves query parameters on server-side root and canonical trailing-slash redirects and marks tokenized redirects no-store", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "api-url-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://render.arcanada.page"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const api = createApiApp({ config, store, verifier, metrics: new PilotMetrics() });

    const qs = "?token=abc123&returnTo=%2Fapp%3Ftab%3D1&utm_source=notify";

    const rootEn = await api.inject({ method: "GET", url: `/${qs}` });
    expect(rootEn.statusCode).toBe(302);
    expect(rootEn.headers.location).toBe(`/en/${qs}`);
    expect(rootEn.headers["cache-control"]).toBe("private, no-store");

    const rootRu = await api.inject({
      method: "GET",
      url: `/${qs}`,
      headers: { "cf-ipcountry": "RU" }
    });
    expect(rootRu.statusCode).toBe(302);
    expect(rootRu.headers.location).toBe(`/ru/${qs}`);

    const rootZh = await api.inject({
      method: "GET",
      url: `/${qs}`,
      headers: { "cf-ipcountry": "SG" }
    });
    expect(rootZh.statusCode).toBe(302);
    expect(rootZh.headers.location).toBe(`/zh-Hans/${qs}`);

    for (const [from, to] of [
      ["/en", "/en/"],
      ["/ru", "/ru/"],
      ["/zh-Hans", "/zh-Hans/"],
      ["/zh-hans", "/zh-Hans/"],
      ["/zh-hans/", "/zh-Hans/"]
    ] as const) {
      const res = await api.inject({ method: "GET", url: `${from}${qs}` });
      expect(res.statusCode).toBe(301);
      expect(res.headers.location).toBe(`${to}${qs}`);
      expect(res.headers["cache-control"]).toBe("private, no-store");
    }

    // Bare trailing `?` is dropped cleanly
    const bareQ = await api.inject({ method: "GET", url: "/?" });
    expect(bareQ.statusCode).toBe(302);
    expect(bareQ.headers.location).toBe("/en/");
  });
});
