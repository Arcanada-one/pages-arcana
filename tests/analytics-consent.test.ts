import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";

const GA_ID = "G-TEST123456";
const KEY = "pages_arcana_analytics_consent";
const SESSION_KEY = "pages_arcana_analytics_rejected";
const LANGS = ["en", "ru", "zh-Hans"] as const;

describe("landing analytics consent", () => {
  let tmp: string;
  let store: PagesStore;
  let api: ReturnType<typeof createApiApp>;
  let script = "";
  const html: Record<string, string> = {};
  const csp: Record<string, string> = {};

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pages-consent-"));
    const config = loadConfig({ DATA_DIR: tmp, GA4_MEASUREMENT_ID: GA_ID });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks: { keys: [] }
    });
    api = createApiApp({ config, store, verifier, metrics: new PilotMetrics(), cache: new RenderCache() });
    for (const lang of LANGS) {
      const res = await api.inject({ method: "GET", url: `/${lang}/` });
      html[lang] = res.body;
      csp[lang] = String(res.headers["content-security-policy"]);
    }
    script = (await api.inject({ method: "GET", url: "/ga-init.js" })).body;
  });

  afterAll(async () => {
    await api?.close();
    store?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  interface BootOptions {
    saved?: string;
    sessionRejected?: boolean;
    localWritesFail?: boolean;
    sessionWritesFail?: boolean;
    href?: string;
    referrer?: string;
    cookie?: string;
  }

  function boot(opts: BootOptions = {}) {
    const local = new Map(opts.saved === undefined ? [] : [[KEY, opts.saved]]);
    const session = new Map(opts.sessionRejected ? [[SESSION_KEY, "1"]] : []);
    const requests: string[] = [];
    const cookieWrites: string[] = [];
    let reloads = 0;
    let localWritesFail = opts.localWritesFail ?? false;
    const elements = new Map<string, any>();
    const element = (id: string) => {
      if (!elements.has(id)) {
        const listeners: Record<string, (ev?: any) => void> = {};
        elements.set(id, {
          hidden: true,
          listeners,
          focused: false,
          addEventListener: (type: string, fn: (ev?: any) => void) => { listeners[type] = fn; },
          setAttribute: () => {},
          focus() { this.focused = true; }
        });
      }
      return elements.get(id);
    };
    const document = {
      readyState: "complete",
      referrer: opts.referrer ?? "",
      getElementById: element,
      createElement: () => ({}),
      head: { appendChild: (tag: { src: string }) => requests.push(tag.src) },
      get cookie() { return opts.cookie ?? ""; },
      set cookie(value: string) { cookieWrites.push(value); },
      addEventListener: () => {}
    };
    const location = new URL(opts.href ?? "https://arcanada.page/en/");
    const windowListeners: Record<string, (ev: any) => void> = {};
    const window: any = {
      location: Object.assign(location, { reload: () => { reloads += 1; } }),
      addEventListener: (type: string, fn: (ev: any) => void) => { windowListeners[type] = fn; }
    };
    const localStorage = {
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => { if (localWritesFail) throw new Error("blocked"); local.set(k, v); }
    };
    const sessionStorage = {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => { if (opts.sessionWritesFail) throw new Error("blocked"); session.set(k, v); },
      removeItem: (k: string) => { if (opts.sessionWritesFail) throw new Error("blocked"); session.delete(k); }
    };
    window.document = document;
    runInNewContext(script, { window, document, localStorage, sessionStorage, location, URL, URLSearchParams, Date, encodeURIComponent });
    const commands = (): any[][] => (window.dataLayer ?? []).map((entry: ArrayLike<unknown>) => Array.from(entry));
    return {
      window,
      requests,
      local,
      session,
      cookieWrites,
      commands,
      element,
      windowListeners,
      reloads: () => reloads,
      failLocalWrites: () => { localWritesFail = true; },
      restoreLocalWrites: () => { localWritesFail = false; },
      click: (id: string) => element(id).listeners.click?.({ preventDefault: () => {} }),
      config: () => commands().find((c) => c[0] === "config")?.[2]
    };
  }

  it("ships no Google tag in the HTML of any language; only a first-party script", () => {
    for (const lang of LANGS) {
      expect(html[lang]).not.toContain("googletagmanager.com");
      expect(html[lang]).toContain('<script defer src="/ga-init.js"></script>');
      expect(html[lang]).toContain('id="analytics-consent-panel"');
      expect(html[lang]).toContain('id="analytics-consent-accept"');
      expect(html[lang]).toContain('id="analytics-consent-reject"');
      expect(html[lang]).toContain('id="analytics-consent-settings"');
      // The unrelated "decline and leave the site" link stays.
      expect(html[lang]).toContain('class="btn-decline" href="/decline"');
      // The policy is not loosened.
      expect(csp[lang]).toContain("script-src 'self' https://www.googletagmanager.com;");
      expect(csp[lang]).not.toContain("unsafe");
    }
    expect(html.en).toContain(">Accept analytics</button>");
    expect(html.ru).toContain(">Разрешить аналитику</button>");
    expect(html["zh-Hans"]).toContain(">接受分析</button>");
  });

  it("asks a new visitor and requests nothing from Google", () => {
    const page = boot();
    expect(page.requests).toEqual([]);
    expect(page.element("analytics-consent-panel").hidden).toBe(false);
    expect(page.element("analytics-consent-settings").hidden).toBe(false);
    expect(page.window[`ga-disable-${GA_ID}`]).toBe(true);
    expect(page.config()).toBeUndefined();
  });

  it("loads the tag once after acceptance and remembers it", () => {
    const page = boot();
    page.click("analytics-consent-accept");
    page.click("analytics-consent-accept");
    expect(page.requests).toEqual([`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`]);
    expect(page.local.get(KEY)).toBe("accepted");
    expect(page.window[`ga-disable-${GA_ID}`]).toBe(false);
    expect(page.element("analytics-consent-panel").hidden).toBe(true);
    const next = boot({ saved: "accepted" });
    expect(next.requests).toHaveLength(1);
    expect(next.element("analytics-consent-panel").hidden).toBe(true);
  });

  it("remembers rejection and never loads the tag", () => {
    const page = boot();
    page.click("analytics-consent-reject");
    expect(page.local.get(KEY)).toBe("rejected");
    expect(page.element("analytics-consent-panel").hidden).toBe(true);
    expect(page.requests).toEqual([]);
    const next = boot({ saved: "rejected" });
    expect(next.requests).toEqual([]);
    expect(next.element("analytics-consent-panel").hidden).toBe(true);
  });

  it("can be changed later: revocation disables, clears GA cookies and reloads; acceptance after rejection works", () => {
    const page = boot({ saved: "accepted", cookie: "_ga=GA1.1.1.2; _ga_TEST123456=GS1; theme=x" });
    page.click("analytics-consent-settings");
    expect(page.element("analytics-consent-panel").hidden).toBe(false);
    page.click("analytics-consent-reject");
    expect(page.local.get(KEY)).toBe("rejected");
    expect(page.window[`ga-disable-${GA_ID}`]).toBe(true);
    expect(page.reloads()).toBe(1);
    expect(page.cookieWrites.some((c) => c.startsWith("_ga=;"))).toBe(true);
    expect(page.cookieWrites.some((c) => c.startsWith("_ga_TEST123456=;"))).toBe(true);
    expect(page.cookieWrites.some((c) => c.startsWith("theme="))).toBe(false);

    const again = boot({ saved: "rejected" });
    again.click("analytics-consent-settings");
    again.click("analytics-consent-accept");
    expect(again.requests).toHaveLength(1);
  });

  it("returns focus to the settings control after a choice made from it", () => {
    const page = boot({ saved: "rejected" });
    page.click("analytics-consent-settings");
    page.click("analytics-consent-reject");
    expect(page.element("analytics-consent-settings").focused).toBe(true);
    const first = boot();
    first.click("analytics-consent-reject");
    expect(first.element("analytics-consent-settings").focused).toBe(false);
  });

  it("renders no panel, control or script without a measurement id", async () => {
    const config = loadConfig({ DATA_DIR: tmp });
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer, jwksUri: config.authJwksUri, audience: config.authAudience, localJwks: { keys: [] }
    });
    const bare = createApiApp({ config, store, verifier, metrics: new PilotMetrics(), cache: new RenderCache() });
    const body = (await bare.inject({ method: "GET", url: "/en/" })).body;
    expect(body).not.toContain("analytics-consent");
    expect(body).not.toContain("/ga-init.js");
    await bare.close();
  });

  it("stops when another tab revokes", () => {
    const page = boot({ saved: "accepted" });
    page.windowListeners.storage?.({ key: KEY, newValue: "rejected" });
    expect(page.window[`ga-disable-${GA_ID}`]).toBe(true);
    expect(page.reloads()).toBe(1);
  });

  it("fails closed when storage cannot be written", () => {
    const stale = boot({ saved: "accepted", localWritesFail: true });
    expect(stale.requests).toEqual([]);

    const revoke = boot({ saved: "accepted" });
    revoke.failLocalWrites();
    revoke.click("analytics-consent-reject");
    expect(revoke.session.get(SESSION_KEY)).toBe("1");
    expect(revoke.reloads()).toBe(1);
    expect(boot({ saved: "accepted", sessionRejected: true }).requests).toEqual([]);

    const neither = boot({ saved: "accepted", sessionWritesFail: true });
    neither.failLocalWrites();
    neither.click("analytics-consent-reject");
    expect(neither.window[`ga-disable-${GA_ID}`]).toBe(true);
    expect(neither.reloads()).toBe(0);
    expect(neither.element("analytics-consent-error").hidden).toBe(false);

    const retry = boot({ saved: "accepted", sessionWritesFail: true });
    retry.failLocalWrites();
    retry.click("analytics-consent-reject");
    retry.restoreLocalWrites();
    retry.click("analytics-consent-accept");
    expect(retry.window[`ga-disable-${GA_ID}`]).toBe(false);
    expect(retry.requests).toHaveLength(1);

    const accept = boot({ localWritesFail: true });
    accept.click("analytics-consent-accept");
    expect(accept.requests).toEqual([]);
    expect(accept.element("analytics-consent-error").hidden).toBe(false);
  });

  it.each([
    ["https://arcanada.page/en/", "https://arcanada.page/en/"],
    ["https://arcanada.page/ru/?token=s3cret&email=a%40b.c", "https://arcanada.page/ru/"],
    [
      "https://arcanada.page/en/?utm_source=mail&token=s3cret&utm_campaign=a+b#access_token=x",
      "https://arcanada.page/en/?utm_source=mail&utm_campaign=a+b"
    ],
    ["https://arcanada.page/zh-Hans/?UTM_source=x&xutm_a=1&utm=2#frag", "https://arcanada.page/zh-Hans/"]
  ])("sends %s to Google as %s", (href, expected) => {
    const page = boot({ saved: "accepted", href });
    expect(page.config()?.page_location).toBe(expected);
    expect(JSON.stringify(page.commands())).not.toMatch(/s3cret|access_token/);
  });

  it("strips the referrer: origin only for other sites, cleaned address for this one", () => {
    const external = boot({ saved: "accepted", referrer: "https://mail.example/inbox?id=s3cret#x" });
    expect(external.config()?.page_referrer).toBe("https://mail.example/");
    const own = boot({ saved: "accepted", referrer: "https://arcanada.page/ru/?token=s3cret&utm_medium=m" });
    expect(own.config()?.page_referrer).toBe("https://arcanada.page/ru/?utm_medium=m");
  });

  it.each(["/bQ2Jm6Mt", "/bQ2Jm6Mt?utm_source=x", "/p/pg_secret", "/a/bQ2Jm6Mt/3/as_1", "/v/sharetoken", "/en/x"])(
    "never names a published page (%s) as the referrer",
    (path) => {
      const page = boot({ saved: "accepted", referrer: `https://arcanada.page${path}` });
      expect(page.config()?.page_referrer).toBe("https://arcanada.page/");
      expect(JSON.stringify(page.commands())).not.toMatch(/bQ2Jm6Mt|pg_secret|sharetoken/);
    }
  );
});
