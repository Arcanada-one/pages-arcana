import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";
import type { PageViewPayload } from "../src/analytics/ga4-mp.js";

describe("PA-09 GA4, GSC/robots, No-Privacy Disclosure (EN/RU), Decline redirect, and zero-JS renderer MP tracking", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  let store: PagesStore;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-pa09-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "pa09-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    store?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string) {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "pa09-test-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it("renders separate /en/ and /ru/ landing pages, switchers, /.well-known/visitor-locale, GA4, GSC, strict CSP, /decline 302, robots.txt, and sitemap.xml on API origin", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "api-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://pages.arcanada.ai",
      RENDERER_ORIGIN: "https://pages-render.arcanada.ai",
      GA4_MEASUREMENT_ID: "G-T6YF9YN75K",
      GA4_API_SECRET: "top-secret-mp-key-never-leak",
      GSC_VERIFICATION_TOKEN: "gsc-verify-token-example"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const api = createApiApp({ config, store, verifier, metrics });

    // Bare GET / redirects based on CF-IPCountry -> Accept-Language -> fallback en
    const rootDefault = await api.inject({ method: "GET", url: "/" });
    expect(rootDefault.statusCode).toBe(302);
    expect(rootDefault.headers.location).toBe("/en/");
    expect(rootDefault.headers["cache-control"]).toBe("private, no-store");
    expect(rootDefault.headers.vary).toBe("CF-IPCountry, Accept-Language");
    expect(rootDefault.headers["x-selected-language"]).toBe("en");
    expect(rootDefault.headers["content-language"]).toBe("en");
    expect(rootDefault.headers["set-cookie"]).toBeUndefined();

    const rootRuCountry = await api.inject({
      method: "GET",
      url: "/",
      headers: { "cf-ipcountry": "kz", "accept-language": "en-US,en;q=0.9" }
    });
    expect(rootRuCountry.statusCode).toBe(302);
    expect(rootRuCountry.headers.location).toBe("/ru/");
    expect(rootRuCountry.headers["x-visitor-country"]).toBe("KZ");
    expect(rootRuCountry.headers["x-selected-language"]).toBe("ru");
    expect(rootRuCountry.headers["cache-control"]).toBe("private, no-store");
    expect(rootRuCountry.headers["set-cookie"]).toBeUndefined();

    const rootRuAccept = await api.inject({
      method: "GET",
      url: "/",
      headers: { "cf-ipcountry": "DE", "accept-language": "ru-RU,ru;q=0.9,en;q=0.5" }
    });
    expect(rootRuAccept.statusCode).toBe(302);
    expect(rootRuAccept.headers.location).toBe("/ru/");
    expect(rootRuAccept.headers["x-visitor-country"]).toBe("DE");

    // Trailing slash canonical redirects
    const enNoSlash = await api.inject({ method: "GET", url: "/en" });
    expect(enNoSlash.statusCode).toBe(301);
    expect(enNoSlash.headers.location).toBe("/en/");
    const ruNoSlash = await api.inject({ method: "GET", url: "/ru" });
    expect(ruNoSlash.statusCode).toBe(301);
    expect(ruNoSlash.headers.location).toBe("/ru/");

    // Same-origin GET & HEAD /.well-known/visitor-locale
    const localeGet = await api.inject({
      method: "GET",
      url: "/.well-known/visitor-locale",
      headers: { "cf-ipcountry": "RU", "accept-language": "en-US" }
    });
    expect(localeGet.statusCode).toBe(200);
    expect(localeGet.headers["cache-control"]).toBe("private, no-store");
    expect(localeGet.headers.vary).toBe("CF-IPCountry, Accept-Language");
    expect(localeGet.headers["x-visitor-country"]).toBe("RU");
    expect(localeGet.headers["x-selected-language"]).toBe("ru");
    expect(localeGet.headers["content-language"]).toBe("ru");
    expect(localeGet.headers["set-cookie"]).toBeUndefined();
    const localeJson = localeGet.json();
    expect(localeJson).toEqual({
      country: "RU",
      language: "ru",
      supportedLanguages: ["en", "ru"],
      source: "country"
    });
    expect(JSON.stringify(localeJson)).not.toContain("ip");

    const localeHead = await api.inject({
      method: "HEAD",
      url: "/.well-known/visitor-locale",
      headers: { "cf-ipcountry": "DE" }
    });
    expect(localeHead.statusCode).toBe(200);
    expect(localeHead.headers["cache-control"]).toBe("private, no-store");
    expect(localeHead.headers["x-visitor-country"]).toBe("DE");
    expect(localeHead.headers["x-selected-language"]).toBe("en");
    expect(localeHead.headers["content-language"]).toBe("en");
    expect(localeHead.headers["set-cookie"]).toBeUndefined();

    // /en/ — strictly English only, GA4, GSC, /site-ui.js, hreflang, canonical, switchers, no Set-Cookie
    const landingEn = await api.inject({ method: "GET", url: "/en/" });
    expect(landingEn.statusCode).toBe(200);
    expect(landingEn.headers["content-language"]).toBe("en");
    expect(landingEn.headers["set-cookie"]).toBeUndefined();
    expect(landingEn.body).toContain('<html lang="en" data-page-lang="en">');
    expect(landingEn.body).toContain('<link rel="canonical" href="https://pages.arcanada.ai/en/">');
    expect(landingEn.body).toContain('<link rel="alternate" hreflang="en" href="https://pages.arcanada.ai/en/">');
    expect(landingEn.body).toContain('<link rel="alternate" hreflang="ru" href="https://pages.arcanada.ai/ru/">');
    expect(landingEn.body).toContain('<link rel="alternate" hreflang="x-default" href="https://pages.arcanada.ai/en/">');
    expect(landingEn.body).toContain('<script src="/site-ui.js"></script>');
    expect(landingEn.body).toContain("https://www.googletagmanager.com/gtag/js?id=G-T6YF9YN75K");
    expect(landingEn.body).toContain('<script defer src="/ga-init.js"></script>');
    expect(landingEn.body).toContain('<meta name="google-site-verification" content="gsc-verify-token-example">');
    expect(landingEn.body).not.toContain("top-secret-mp-key-never-leak");
    expect(landingEn.body).toContain('data-lang-switch="en"');
    expect(landingEn.body).toContain('data-lang-switch="ru"');
    expect(landingEn.body).toContain("data-theme-toggle");

    // Strict CSP allowing first-party /site-ui.js & gtag.js without unsafe-inline scripts
    const csp = String(landingEn.headers["content-security-policy"]);
    expect(csp).toContain("script-src 'self' https://www.googletagmanager.com");
    expect(csp).toContain("connect-src 'self' https://*.google-analytics.com");
    expect(csp).not.toContain("script-src 'unsafe-inline'");

    // EN page has EN disclosure and ZERO Cyrillic/Russian text
    expect(landingEn.body).toContain("complete absence of privacy and confidentiality");
    expect(landingEn.body).toContain("Google Analytics");
    expect(landingEn.body).toContain("contacts/friends");
    expect(landingEn.body).toContain('href="/decline">Decline and leave</a>');
    expect(landingEn.body).not.toMatch(/[А-Яа-яЁё]/);

    // /ru/ — strictly Russian only, reciprocal hreflang, canonical, switchers, no mixed EN disclosure
    const landingRu = await api.inject({ method: "GET", url: "/ru/" });
    expect(landingRu.statusCode).toBe(200);
    expect(landingRu.headers["content-language"]).toBe("ru");
    expect(landingRu.headers["set-cookie"]).toBeUndefined();
    expect(landingRu.body).toContain('<html lang="ru" data-page-lang="ru">');
    expect(landingRu.body).toContain('<link rel="canonical" href="https://pages.arcanada.ai/ru/">');
    expect(landingRu.body).toContain('<link rel="alternate" hreflang="en" href="https://pages.arcanada.ai/en/">');
    expect(landingRu.body).toContain('<link rel="alternate" hreflang="ru" href="https://pages.arcanada.ai/ru/">');
    expect(landingRu.body).toContain('<link rel="alternate" hreflang="x-default" href="https://pages.arcanada.ai/en/">');
    expect(landingRu.body).toContain('<script src="/site-ui.js"></script>');
    expect(landingRu.body).toContain("полным отсутствием приватности и конфиденциальности");
    expect(landingRu.body).toContain("контактами/друзьями");
    expect(landingRu.body).toContain('href="/decline">Отказаться и уйти</a>');
    expect(landingRu.body).not.toContain("complete absence of privacy and confidentiality");
    expect(landingRu.body).not.toContain("Decline and leave");

    // First-party /site-ui.js
    const siteUi = await api.inject({ method: "GET", url: "/site-ui.js" });
    expect(siteUi.statusCode).toBe(200);
    expect(siteUi.headers["content-type"]).toContain("application/javascript");
    expect(siteUi.headers["set-cookie"]).toBeUndefined();
    expect(siteUi.body).toContain("pages_arcana_theme");
    expect(siteUi.body).toContain("pages_arcana_lang");
    expect(siteUi.body).toContain("prefers-color-scheme: light");

    // First-party /ga-init.js
    const gaInit = await api.inject({ method: "GET", url: "/ga-init.js" });
    expect(gaInit.statusCode).toBe(200);
    expect(gaInit.headers["content-type"]).toContain("application/javascript");
    expect(gaInit.body).toContain('"G-T6YF9YN75K"');
    expect(gaInit.body).not.toContain("top-secret-mp-key-never-leak");

    // /decline -> 302 https://arcanada.ai (works with zero JS)
    const decline = await api.inject({ method: "GET", url: "/decline" });
    expect(decline.statusCode).toBe(302);
    expect(decline.headers.location).toBe("https://arcanada.ai");
    expect(decline.headers["x-robots-tag"]).toBe("noindex, nofollow");

    // /robots.txt & /sitemap.xml
    const robots = await api.inject({ method: "GET", url: "/robots.txt" });
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toContain("Allow: /");
    expect(robots.body).toContain("Disallow: /v/");
    expect(robots.body).toContain("Disallow: /p/");
    expect(robots.body).toContain("Disallow: /api/");
    expect(robots.body).toContain("Sitemap: https://pages.arcanada.ai/sitemap.xml");

    const sitemap = await api.inject({ method: "GET", url: "/sitemap.xml" });
    expect(sitemap.statusCode).toBe(200);
    expect(sitemap.body).toContain("<loc>https://pages.arcanada.ai/en/</loc>");
    expect(sitemap.body).toContain("<loc>https://pages.arcanada.ai/ru/</loc>");
    expect(sitemap.body).not.toContain("<loc>https://pages.arcanada.ai/</loc>");
  });

  it("preserves zero-JS sandbox on rendered pages, emits X-Robots-Tag noindex/nofollow, shows compact EN/RU notice, and tracks via server-side GA4 MP", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "ren-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://pages.arcanada.ai",
      RENDERER_ORIGIN: "https://pages-render.arcanada.ai",
      PILOT_ALLOWED_SUBJECTS: "pilot-owner",
      GA4_MEASUREMENT_ID: "G-T6YF9YN75K",
      GA4_API_SECRET: "top-secret-mp-key-never-leak"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(100);
    const tracked: PageViewPayload[] = [];
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({
      config,
      store,
      verifier,
      metrics,
      cache,
      analytics: {
        async trackPageView(payload) {
          tracked.push(payload);
          return true;
        }
      }
    });

    const ownerToken = await mint("pilot-owner", "pages:read pages:write pages:share");
    const created = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { title: "Analytics Test Page", html: "<p>Hello</p>", css: "" }
      })
    ).json();
    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${created.id}/share`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const sharePath = new URL(shared.links.unlisted).pathname;

    // Unlisted (cache miss + cache hit) and private preview must NOT send third-party analytics
    const view1 = await renderer.inject({ method: "GET", url: sharePath });
    const view2 = await renderer.inject({ method: "GET", url: sharePath });
    const priv = await renderer.inject({
      method: "GET",
      url: `/p/${created.id}`,
      headers: { authorization: `Bearer ${ownerToken}` }
    });
    expect(view1.statusCode).toBe(200);
    expect(view2.statusCode).toBe(200);
    expect(priv.statusCode).toBe(200);
    expect(tracked).toHaveLength(0);

    const ready = (await renderer.inject({ method: "GET", url: "/ready" })).json();
    expect(ready.ga4MeasurementProtocolConfigured).toBe(false);
    expect(ready.thirdPartyAnalyticsForPrivateAndUnlisted).toBe(false);

    // Zero-JS sandbox preserved + X-Robots-Tag noindex, nofollow
    expect(view1.headers["content-security-policy"]).toContain("script-src 'none'");
    expect(view1.headers["content-security-policy"]).toContain("sandbox");
    expect(view1.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(view1.body).not.toContain("<script");
    expect(view1.body).not.toContain("top-secret-mp-key-never-leak");
    expect(view1.body).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(view1.body).toContain("No privacy / confidentiality");
    expect(view1.body).toContain("Без приватности и конфиденциальности");
    expect(view1.body).toContain('href="https://pages.arcanada.ai/decline"');

    // Renderer robots.txt & /decline
    const renRobots = await renderer.inject({ method: "GET", url: "/robots.txt" });
    expect(renRobots.statusCode).toBe(200);
    expect(renRobots.body).toContain("Disallow: /");
    expect(renRobots.headers["x-robots-tag"]).toBe("noindex, nofollow");

    const renDecline = await renderer.inject({ method: "GET", url: "/decline" });
    expect(renDecline.statusCode).toBe(302);
    expect(renDecline.headers.location).toBe("https://arcanada.ai");
  });
});
