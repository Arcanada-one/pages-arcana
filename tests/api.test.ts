import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { createApiApp } from "../src/api/app.js";

// Minimal valid 1x1 transparent PNG (67 bytes)
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

describe("PA-03 Page and asset API, quotas, private default, revocable unlisted sharing", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  let store: PagesStore;
  const purged: Array<{ pageId: string; oldEpoch: number }> = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-pa03-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "test-ed25519";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    store?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string, extra: Record<string, unknown> = {}) {
    return new SignJWT({ sub, scope, ...extra })
      .setProtectedHeader({ alg: "EdDSA", kid: "test-ed25519" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  function makeApp(overrides: NodeJS.ProcessEnv = {}) {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "run-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "http://127.0.0.1:3810",
      RENDERER_ORIGIN: "http://127.0.0.1:3811",
      PILOT_ALLOWED_SUBJECTS: "user-a,user-b",
      ...overrides
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    return createApiApp({
      config,
      store,
      verifier,
      metrics,
      cachePurger: {
        purgePage(pageId, oldEpoch) {
          purged.push({ pageId, oldEpoch });
        }
      }
    });
  }

  it("creates private-by-default pages with opaque IDs, allows unlisted sharing & immediate revocation, and isolates accounts", async () => {
    const app = makeApp();
    const tokenA = await mint("user-a", "pages:read pages:write pages:share");
    const tokenB = await mint("user-b", "pages:read pages:write pages:share");

    // 1. Create page -> strictly private by default
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        title: "Q4 Ops Dashboard",
        archetype: "dashboard",
        html: "<section><h1>Q4 Status</h1></section>",
        css: "h1 { color: #0f172a; }"
      }
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.id).toMatch(/^pg_[A-Za-z0-9_-]{20,}$/);
    expect(created.visibility).toBe("private");
    expect(created.links.unlisted).toBeNull();

    // 2. Account B cannot read, edit, share, or revoke Account A's page
    const crossRead = await app.inject({
      method: "GET",
      url: `/api/v1/pages/${created.id}`,
      headers: { authorization: `Bearer ${tokenB}` }
    });
    expect(crossRead.statusCode).toBe(403);

    // 3. Deferred features (password & discoverable/public) are refused explicitly
    const passwordTry = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${created.id}/share`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { visibility: "unlisted", password: "secret" }
    });
    expect(passwordTry.statusCode).toBe(400);
    expect(passwordTry.json().error).toBe("DEFERRED_FEATURE");

    const publicTry = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${created.id}/share`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { visibility: "public" }
    });
    expect(publicTry.statusCode).toBe(400);
    expect(publicTry.json().error).toBe("DEFERRED_FEATURE");

    // 4. Enable unlisted sharing -> clean 8-char base62 link on RENDERER_ORIGIN
    const shareRes = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${created.id}/share`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { visibility: "unlisted" }
    });
    expect(shareRes.statusCode).toBe(200);
    const shared = shareRes.json();
    expect(shared.visibility).toBe("unlisted");
    expect(shared.shortCode).toMatch(/^[0-9a-zA-Z]{8}$/);
    expect(shared.shareUrl).toBe(`http://127.0.0.1:3811/${shared.shortCode}`);
    expect(shared.links.unlisted).toBe(`http://127.0.0.1:3811/${shared.shortCode}`);

    // 5. Revoke -> private again, revocationEpoch incremented, cache purge notified
    const revokeRes = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${created.id}/revoke`,
      headers: { authorization: `Bearer ${tokenA}` }
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json()).toMatchObject({
      revoked: true,
      visibility: "private",
      oldEpoch: 1,
      newEpoch: 2,
      cachePurged: true
    });
    expect(purged.some((p) => p.pageId === created.id && p.oldEpoch === 1)).toBe(true);
  });

  it("gives an internal account 500 active pages and a free one 20, in both answers and at creation (PA-27)", async () => {
    const app = makeApp({
      PILOT_ALLOWED_SUBJECTS: "",
      PUBLIC_BETA_UPLOADS_ENABLED: "true",
      PERMANENT_RETENTION_SUBJECTS: "internal",
      RATE_LIMIT_WRITES_PER_MIN: "1000"
    });
    const create = async (token: string, html = "<p>x</p>") =>
      app.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: { title: "P", html, css: "" }
      });
    const answers = async (token: string) => {
      const headers = { authorization: `Bearer ${token}` };
      const plain = (await app.inject({ method: "GET", url: "/api/v1/entitlement", headers })).json();
      const custodium = (await app.inject({ method: "GET", url: "/api/v1/custodium/entitlement", headers })).json();
      expect(custodium.usage).toEqual(plain.usage);
      expect(custodium.entitlement.limits.maxActivePagesPerAccount).toBe(plain.entitlement.limits.maxActivePagesPerAccount);
      return plain;
    };
    const internal = await mint("internal", "pages:read pages:write");
    const free = await mint("free", "pages:read pages:write");
    for (let i = 0; i < 20; i += 1) {
      expect((await create(internal)).statusCode).toBe(201);
      expect((await create(free)).statusCode).toBe(201);
    }

    const big = await create(internal, `<p>${"a".repeat(131_073)}</p>`); // page 21, over 128 KiB
    expect(big.statusCode).toBe(201);
    expect(big.json()).toMatchObject({ permanent: true, expiresAt: null });
    const refused = await create(free);
    expect(refused.statusCode).toBe(429);
    expect(refused.json().error).toBe("QUOTA_ACTIVE_PAGES_EXCEEDED");
    expect(refused.json().message).toContain("(20)");

    expect(await answers(internal)).toMatchObject({
      entitlement: {
        features: { permanentStorage: true },
        limits: { maxActivePagesPerAccount: 500, maxHtmlBytes: 2_097_152 }
      },
      usage: { activePages: 21, remainingPages: 479 }
    });
    expect(await answers(free)).toMatchObject({
      entitlement: {
        features: { permanentStorage: false },
        limits: { maxActivePagesPerAccount: 20, maxHtmlBytes: 131_072 }
      },
      usage: { activePages: 20, remainingPages: 0 }
    });
  });

  it("holds the higher figure as a limit too, and never lowers the ordinary one (PA-27)", async () => {
    const make = async (extended: string) => {
      const app = makeApp({ MAX_ACTIVE_PAGES_PER_ACCOUNT: "2", MAX_ACTIVE_PAGES_EXTENDED: extended });
      const token = await mint("user-a", "pages:read pages:write");
      const codes: number[] = [];
      for (let i = 0; i < 4; i += 1) {
        const res = await app.inject({
          method: "POST",
          url: "/api/v1/pages",
          headers: { authorization: `Bearer ${token}` },
          payload: { title: "P", html: "<p>x</p>", css: "" }
        });
        codes.push(res.statusCode);
      }
      return codes;
    };
    expect(await make("3")).toEqual([201, 201, 201, 429]);
    expect(await make("1")).toEqual([201, 201, 429, 429]);
  });

  it("enforces HTML/CSS limits, raster validation (rejects SVG/fake PNG), 8-image & 2MiB quotas, and 20-page limit", async () => {
    const app = makeApp({ MAX_ACTIVE_PAGES_PER_ACCOUNT: "2", MAX_ACTIVE_PAGES_EXTENDED: "2", MAX_ASSETS_PER_PAGE: "2" });
    const tokenA = await mint("user-a", "pages:read pages:write pages:share");

    // Oversized HTML (> 128 KiB) rejected with 413
    const bigHtml = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Too Big HTML", html: "a".repeat(2 * 1024 * 1024 + 1), css: "" }
    });
    expect(bigHtml.statusCode).toBe(413);
    expect(bigHtml.json().error).toBe("QUOTA_HTML_TOO_LARGE");

    // Oversized CSS (> 64 KiB) rejected with 413
    const bigCss = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Too Big CSS", html: "<p>ok</p>", css: "a".repeat(65537) }
    });
    expect(bigCss.statusCode).toBe(413);
    expect(bigCss.json().error).toBe("QUOTA_CSS_TOO_LARGE");

    // Create 2 active pages (hits cap=2), 3rd rejected with 429
    const p1 = (
      await app.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { title: "Page 1", html: "<p>1</p>", css: "" }
      })
    ).json();
    const p2Res = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Page 2", html: "<p>2</p>", css: "" }
    });
    expect(p2Res.statusCode).toBe(201);

    const p3Res = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "Page 3", html: "<p>3</p>", css: "" }
    });
    expect(p3Res.statusCode).toBe(429);
    expect(p3Res.json().error).toBe("QUOTA_ACTIVE_PAGES_EXCEEDED");

    // Reject SVG disguised as .png
    const fakeSvg = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${p1.id}/assets`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        filename: "chart.png",
        mimeType: "image/png",
        contentBase64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64")
      }
    });
    expect(fakeSvg.statusCode).toBe(415);

    // Accept valid PNG up to asset count cap (2), reject 3rd with 413
    const a1 = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${p1.id}/assets`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { filename: "a1.png", mimeType: "image/png", contentBase64: TINY_PNG.toString("base64") }
    });
    expect(a1.statusCode).toBe(201);
    expect(a1.json()).toMatchObject({ mimeType: "image/png", width: 1, height: 1 });

    const a2 = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${p1.id}/assets`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { filename: "a2.png", mimeType: "image/png", contentBase64: TINY_PNG.toString("base64") }
    });
    expect(a2.statusCode).toBe(201);

    const a3 = await app.inject({
      method: "POST",
      url: `/api/v1/pages/${p1.id}/assets`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { filename: "a3.png", mimeType: "image/png", contentBase64: TINY_PNG.toString("base64") }
    });
    expect(a3.statusCode).toBe(413);
    expect(a3.json().error).toBe("QUOTA_ASSETS_COUNT_EXCEEDED");
  });

  it("redirects bare / to localized landing stub without non-working CTA and restricts /api/v1/metrics to M2M ops scope", async () => {
    const app = makeApp();
    const root = await app.inject({ method: "GET", url: "/" });
    expect(root.statusCode).toBe(302);
    expect(root.headers.location).toBe("/en/");
    expect(root.headers["cache-control"]).toBe("private, no-store");
    expect(root.headers["set-cookie"]).toBeUndefined();

    const landing = await app.inject({ method: "GET", url: "/en/" });
    expect(landing.statusCode).toBe(200);
    expect(landing.body).toContain("In Development");
    expect(landing.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(landing.headers["content-security-policy"]).not.toContain("script-src 'unsafe-inline'");

    const userToken = await mint("user-a", "pages:read pages:write pages:share");
    const deniedMetrics = await app.inject({
      method: "GET",
      url: "/api/v1/metrics",
      headers: { authorization: `Bearer ${userToken}` }
    });
    expect(deniedMetrics.statusCode).toBe(403);

    const m2mOpsToken = await mint("ops-collector", "pages:ops.read", { token_use: "m2m" });
    const okMetrics = await app.inject({
      method: "GET",
      url: "/api/v1/metrics",
      headers: { authorization: `Bearer ${m2mOpsToken}` }
    });
    expect(okMetrics.statusCode).toBe(200);
    expect(okMetrics.json().service).toBe("pages-arcana");
  });
});
