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
import { Ga4MeasurementProtocolTracker, isBotUserAgent } from "../src/analytics/ga4-mp.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

describe("PA-21..PA-23: footer copy, Open Graph / Telegram previews, GA4 bot filtering & view counter", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-pa21-23-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "pa21-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string) {
    return new SignJWT({ sub, scope: "pages:read pages:write pages:share" })
      .setProtectedHeader({ alg: "EdDSA", kid: "pa21-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it("PA-21 & PA-22: emits Part of the Arcanada footer, full OG/Twitter tags, /og-default.png fallback, and cross-origin CORP on images", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "og-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page",
      PILOT_ALLOWED_SUBJECTS: "arcanada-internal"
    });
    const store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(100);
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache });

    const token = await mint("arcanada-internal");

    // 1. Page without images -> falls back to https://arcanada.page/og-default.png
    const p1 = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Subagent Token Cache",
          archetype: "report",
          html: `<article class="note"><header><p class="deck">Detailed observations across 1,000+ Codex and Claude Code sessions.</p></header></article>`,
          css: ""
        }
      })
    ).json();
    const s1 = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${p1.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const r1 = await renderer.inject({
      method: "GET",
      url: `/${s1.shortCode}`,
      headers: { "user-agent": "TelegramBot (like TwitterBot)" }
    });
    expect(r1.statusCode).toBe(200);
    // PA-21 / D156: footer names the laboratory, never "ecosystem"
    expect(r1.body).toContain("A project of the");
    expect(r1.body).toContain("Arcanada Laboratory (LAST)");
    expect(r1.body).not.toContain("ecosystem project");
    // PA-22: OG & Twitter Card tags populated
    expect(r1.body).toContain(`<meta property="og:title" content="Subagent Token Cache">`);
    expect(r1.body).toContain(`content="Detailed observations across 1,000+ Codex and Claude Code sessions."`);
    expect(r1.body).toContain(`<meta property="og:image" content="https://arcanada.page/og-default.png">`);
    expect(r1.body).toContain(`<meta name="twitter:card" content="summary_large_image">`);

    // /og-default.png returns valid PNG with CORP cross-origin on both API & renderer
    for (const app of [api, renderer]) {
      const ogPng = await app.inject({ method: "GET", url: "/og-default.png" });
      expect(ogPng.statusCode).toBe(200);
      expect(ogPng.headers["content-type"]).toContain("image/png");
      expect(ogPng.headers["cross-origin-resource-policy"]).toBe("cross-origin");
      expect(ogPng.rawPayload.subarray(0, 4).toString("hex")).toBe("89504e47");
    }

    // 2. Page WITH uploaded image -> uses first asset URL as og:image with CORP cross-origin
    const p2 = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: { title: "With Cover", archetype: "report", html: "<p>Visual report body text here.</p>", css: "" }
      })
    ).json();
    const a2 = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${p2.id}/assets`,
        headers: { authorization: `Bearer ${token}` },
        payload: { filename: "cover.png", mimeType: "image/png", contentBase64: TINY_PNG.toString("base64") }
      })
    ).json();
    const s2 = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${p2.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const r2 = await renderer.inject({ method: "GET", url: `/${s2.shortCode}` });
    expect(r2.body).toContain(`<meta property="og:image" content="https://arcanada.page/a/${s2.shortCode}/1/${a2.id}">`);
    const assetRes = await renderer.inject({ method: "GET", url: `/a/${s2.shortCode}/1/${a2.id}` });
    expect(assetRes.statusCode).toBe(200);
    expect(assetRes.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    store.close();
  });

  it("PA-23: filters bot/crawler UAs from GA4 & viewCount, enriches GA4 with referrer/country, and increments viewCount on human visits", async () => {
    expect(isBotUserAgent("TelegramBot (like TwitterBot)")).toBe(true);
    expect(isBotUserAgent("LinkedInBot/1.0")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0")).toBe(false);

    const dataDir = fs.mkdtempSync(path.join(tmpDir, "ga4-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page",
      PILOT_ALLOWED_SUBJECTS: "arcanada-internal",
      GA4_MEASUREMENT_ID: "G-T6YF9YN75K",
      GA4_API_SECRET: "secret-test-key"
    });
    const store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(100);
    const sent: Array<Record<string, unknown>> = [];
    const tracker = new Ga4MeasurementProtocolTracker(config, metrics, (async (_url, init) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(null, { status: 204 });
    }) as typeof fetch);

    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache, analytics: tracker });
    const token = await mint("arcanada-internal");

    const page = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: { title: "Analytics Test", archetype: "report", html: "<p>Body</p>", css: "" }
      })
    ).json();
    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${page.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    // Bot hit -> ignored by both viewCount and GA4
    await renderer.inject({
      method: "GET",
      url: `/${shared.shortCode}`,
      headers: { "user-agent": "TelegramBot (like TwitterBot)" }
    });
    // Human hit -> counted + referrer/country passed to GA4 (query stripped from referrer)
    await renderer.inject({
      method: "GET",
      url: `/${shared.shortCode}`,
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0",
        referer: "https://t.me/arcanada_channel/42?secret=drop",
        "cf-ipcountry": "TR"
      }
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    const params = (sent[0]!.events as Array<{ params: Record<string, unknown> }>)[0]!.params;
    expect(params.page_referrer).toBe("https://t.me/arcanada_channel/42");
    expect(params.visitor_country).toBe("TR");

    const meta = (
      await api.inject({
        method: "GET",
        url: `/api/v1/pages/${page.id}`,
        headers: { authorization: `Bearer ${token}` }
      })
    ).json();
    expect(meta.viewCount).toBe(1);
    store.close();
  });
});
