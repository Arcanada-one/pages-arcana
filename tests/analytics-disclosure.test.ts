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

  it("renders GA4 gtag.js, GSC meta tag, strict CSP, EN/RU no-privacy disclosure, /decline 302, robots.txt, and sitemap.xml on API origin", async () => {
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

    const landing = await api.inject({ method: "GET", url: "/" });
    expect(landing.statusCode).toBe(200);
    expect(landing.body).toContain("https://www.googletagmanager.com/gtag/js?id=G-T6YF9YN75K");
    expect(landing.body).toContain('<script defer src="/ga-init.js"></script>');
    expect(landing.body).toContain('<meta name="google-site-verification" content="gsc-verify-token-example">');
    expect(landing.body).not.toContain("top-secret-mp-key-never-leak");

    // Strict CSP allowing gtag.js & GA4 collect without unsafe-inline scripts
    const csp = String(landing.headers["content-security-policy"]);
    expect(csp).toContain("script-src 'self' https://www.googletagmanager.com");
    expect(csp).toContain("connect-src https://*.google-analytics.com");
    expect(csp).not.toContain("script-src 'unsafe-inline'");

    // EN & RU explicit no-privacy disclosure + Decline control
    expect(landing.body).toContain("complete absence of privacy and confidentiality");
    expect(landing.body).toContain("Google Analytics");
    expect(landing.body).toContain("contacts/friends");
    expect(landing.body).toContain("полным отсутствием приватности и конфиденциальности");
    expect(landing.body).toContain("контактами/друзьями");
    expect(landing.body).toContain('href="/decline"');
    expect(landing.body).toContain("Decline and leave / Отказаться и уйти");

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
    expect(sitemap.body).toContain("<loc>https://pages.arcanada.ai/</loc>");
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
