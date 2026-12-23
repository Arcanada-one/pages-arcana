import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";
import { RenderCache } from "../src/renderer/cache.js";
import { PurgeQueue } from "../src/api/purge-queue.js";
import { loggerOptions, redactPath } from "../src/logging.js";
import { cssDepth, htmlDepth } from "../src/sanitizer/content-guard.js";

// PA-SEC-07 and PA-SEC-12.

describe("PA-SEC-07 / PA-SEC-12 API hardening", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  const stores: PagesStore[] = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-sec07-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "sec07";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    for (const s of stores) s.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function mint(sub: string, scope = "pages:read pages:write pages:share") {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "sec07" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  function makeEnv(overrides: NodeJS.ProcessEnv = {}) {
    const config = loadConfig({
      DATA_DIR: fs.mkdtempSync(path.join(tmpDir, "run-")),
      API_ORIGIN: "http://127.0.0.1:3810",
      RENDERER_ORIGIN: "http://127.0.0.1:3811",
      PILOT_ALLOWED_SUBJECTS: "user-a,user-b",
      ...overrides
    });
    const store = new PagesStore(config);
    stores.push(store);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    return { config, store, verifier, metrics: new PilotMetrics() };
  }

  function makeApp(overrides: NodeJS.ProcessEnv = {}, logger?: Parameters<typeof createApiApp>[0]["logger"]) {
    const env = makeEnv(overrides);
    return { app: createApiApp({ ...env, logger }), ...env };
  }

  async function createPage(app: ReturnType<typeof makeApp>["app"], token: string, ip = "198.51.100.1") {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${token}`, "x-real-ip": ip },
      payload: { title: "t", archetype: "report", html: "<p>x</p>", css: "" }
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  it("authenticates before the body is parsed: no token + malformed or huge body is 401, not a parse error", async () => {
    const { app } = makeApp();
    const malformed = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { "content-type": "application/json" },
      payload: "{not json"
    });
    expect(malformed.statusCode).toBe(401);
    const huge = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { "content-type": "application/json" },
      payload: "[" + "1,".repeat(1_900_000) + "1]"
    });
    expect(huge.statusCode).toBe(401);
  });

  it("keeps framework 4xx codes for authenticated clients (400 malformed, 413 oversized, 400 empty JSON delete)", async () => {
    const { app } = makeApp();
    const token = await mint("user-a");
    const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const malformed = await app.inject({ method: "POST", url: "/api/v1/pages", headers: auth, payload: "{not json" });
    expect(malformed.statusCode).toBe(400);
    const oversized = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: auth,
      payload: JSON.stringify({ html: "x".repeat(4 * 1024 * 1024 + 10) })
    });
    expect(oversized.statusCode).toBe(413);
    const id = await createPage(app, token);
    const emptyDelete = await app.inject({ method: "DELETE", url: `/api/v1/pages/${id}`, headers: auth });
    expect(emptyDelete.statusCode).toBe(400);
    expect(emptyDelete.json().error).not.toBe("INTERNAL_ERROR");
  });

  it("limits share, revoke, asset delete and delete per subject", async () => {
    const { app } = makeApp({ RATE_LIMIT_WRITES_PER_MIN: "4" });
    const token = await mint("user-a");
    const other = await mint("user-b");
    const h = { authorization: `Bearer ${token}` };
    const id = await createPage(app, token); // 1
    for (let i = 0; i < 2; i++) {
      const r = await app.inject({ method: "POST", url: `/api/v1/pages/${id}/share`, headers: h, payload: { visibility: "unlisted", rotateToken: true } });
      expect(r.statusCode).toBe(200); // 2, 3
    }
    const revoke = await app.inject({ method: "POST", url: `/api/v1/pages/${id}/revoke`, headers: h }); // 4
    expect(revoke.statusCode).toBe(200);
    for (const req of [
      { method: "POST" as const, url: `/api/v1/pages/${id}/share`, payload: { visibility: "unlisted" } },
      { method: "POST" as const, url: `/api/v1/pages/${id}/revoke` },
      { method: "DELETE" as const, url: `/api/v1/pages/${id}/assets/as_missing` },
      { method: "DELETE" as const, url: `/api/v1/pages/${id}` }
    ]) {
      const r = await app.inject({ ...req, headers: h });
      expect(r.statusCode, `${req.method} ${req.url}`).toBe(429);
      expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
    }
    // another subject is not affected
    expect((await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: `Bearer ${other}` } })).statusCode).toBe(200);
  });

  it("limits every /api route per client address", async () => {
    const { app } = makeApp({ RATE_LIMIT_PER_IP_PER_MIN: "3" });
    const token = await mint("user-a");
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: `Bearer ${token}`, "x-real-ip": "203.0.113.7" } });
      expect(r.statusCode).toBe(200);
    }
    const blocked = await app.inject({ method: "GET", url: "/api/v1/components", headers: { "x-real-ip": "203.0.113.7" } });
    expect(blocked.statusCode).toBe(429);
    const otherIp = await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: `Bearer ${token}`, "x-real-ip": "203.0.113.8" } });
    expect(otherIp.statusCode).toBe(200);
  });

  it("after repeated failed authentications an address may not spend introspection calls; signed tokens still work", async () => {
    const { app } = makeApp({ RATE_LIMIT_AUTH_FAILURES_PER_IP_PER_MIN: "3" });
    const token = await mint("user-a");
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: "Bearer bad.token.value", "x-real-ip": "192.0.2.9" } });
      expect(r.statusCode).toBe(401);
    }
    const locked = await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: "Bearer arc_pat_guess", "x-real-ip": "192.0.2.9" } });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error).toBe("AUTH_RATE_LIMITED");
    const signed = await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: `Bearer ${token}`, "x-real-ip": "192.0.2.9" } });
    expect(signed.statusCode).toBe(200);
  });

  it("takes the proxy address over a client-supplied CF-Connecting-IP", async () => {
    const { app } = makeApp({ RATE_LIMIT_PER_IP_PER_MIN: "1" });
    const first = await app.inject({ method: "GET", url: "/api/v1/components", headers: { "x-real-ip": "198.51.100.50", "cf-connecting-ip": "10.0.0.1" } });
    expect(first.statusCode).toBe(200);
    const spoofed = await app.inject({ method: "GET", url: "/api/v1/components", headers: { "x-real-ip": "198.51.100.50", "cf-connecting-ip": "10.0.0.2" } });
    expect(spoofed.statusCode).toBe(429);
  });

  it("an encoded path cannot skip pre-parse authentication", async () => {
    const { app } = makeApp();
    for (const url of ["/%61pi/v1/pages", "/api/v1/%70ages", "/API/v1/pages"]) {
      const r = await app.inject({ method: "POST", url, headers: { "content-type": "application/json" }, payload: "{not json" });
      expect([401, 404], url).toContain(r.statusCode);
    }
  });

  it("coalesces a burst of rotations into few Cloudflare purge calls of at most 100 URLs", async () => {
    const calls: string[][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        calls.push(JSON.parse(init.body).files);
        return new Response("{}", { status: 200 });
      })
    );
    const { app, metrics } = makeApp({
      CACHE_PURGE_HOOK_URL: "https://api.cloudflare.com/client/v4/zones/abc/purge_cache",
      PURGE_MIN_INTERVAL_MS: "50",
      RATE_LIMIT_WRITES_PER_MIN: "1000"
    });
    const tokens = await Promise.all(["user-a", "user-b"].map((s) => mint(s)));
    const ids: Array<[string, string]> = [];
    for (const t of tokens) {
      for (let i = 0; i < 10; i++) {
        const id = await createPage(app, t);
        await app.inject({ method: "POST", url: `/api/v1/pages/${id}/share`, headers: { authorization: `Bearer ${t}` }, payload: { visibility: "unlisted" } });
        ids.push([t, id]);
      }
    }
    calls.length = 0;
    const burst = await Promise.all(
      ids.flatMap(([t, id]) =>
        [0, 1, 2].map(() =>
          app.inject({ method: "POST", url: `/api/v1/pages/${id}/share`, headers: { authorization: `Bearer ${t}` }, payload: { visibility: "unlisted", rotateToken: true } })
        )
      )
    );
    expect(burst.every((r) => r.statusCode === 200)).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThan(10); // 60 rotations would have been 60 calls
    expect(Math.max(...calls.map((c) => c.length))).toBeLessThanOrEqual(100);
    expect(metrics.snapshot().counters.cache_purge_hook_ok).toBe(calls.length);
  });

  it("revoke reports the edge outcome honestly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { app } = makeApp({ CACHE_PURGE_HOOK_URL: "https://api.cloudflare.com/client/v4/zones/abc/purge_cache", PURGE_MIN_INTERVAL_MS: "0" });
    const token = await mint("user-a");
    const id = await createPage(app, token);
    await app.inject({ method: "POST", url: `/api/v1/pages/${id}/share`, headers: { authorization: `Bearer ${token}` }, payload: { visibility: "unlisted" } });
    const r = await app.inject({ method: "POST", url: `/api/v1/pages/${id}/revoke`, headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ revoked: true, cachePurged: false, edgePurge: "failed" });
  });

  it("refuses HTML and CSS nested too deeply at upload instead of failing at view", async () => {
    const { app } = makeApp();
    const token = await mint("user-a");
    const h = { authorization: `Bearer ${token}` };
    const deepHtml = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: h,
      payload: { title: "t", archetype: "report", html: "<div>".repeat(3000) + "x" + "</div>".repeat(3000), css: "" }
    });
    expect(deepHtml.statusCode).toBe(400);
    expect(deepHtml.json().error).toBe("CONTENT_TOO_DEEP");
    const deepCss = await app.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: h,
      payload: { title: "t", archetype: "report", html: "<p>x</p>", css: "@media screen{".repeat(3000) + "a{color:red}" + "}".repeat(3000) }
    });
    expect(deepCss.statusCode).toBe(400);
    const id = await createPage(app, token);
    const deepUpdate = await app.inject({ method: "PUT", url: `/api/v1/pages/${id}`, headers: h, payload: { html: "<b>".repeat(400) } });
    expect(deepUpdate.statusCode).toBe(400);
    expect(htmlDepth("<div><p>x</p></div>")).toBe(3);
    expect(cssDepth("a{b:c(\"{{{\")} /* { */")).toBe(2);
  });

  it("introspection has a timeout and a negative cache", async () => {
    let calls = 0;
    const hanging = new AuthArcanaVerifier({
      issuer: "https://auth.arcanada.ai",
      jwksUri: "https://auth.arcanada.ai/jwks",
      audience: "pages-arcana",
      localJwks,
      introspectionUrl: "https://auth.example/introspect",
      introspectionTimeoutMs: 50,
      fetchFn: ((_u: string, init: { signal: AbortSignal }) => {
        calls++;
        return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      }) as unknown as typeof fetch
    });
    const started = Date.now();
    await expect(hanging.verifyAuthorizationHeader("Bearer arc_pat_guess1")).rejects.toMatchObject({ code: "AUTH_INTROSPECTION_ERROR" });
    expect(Date.now() - started).toBeLessThan(2000);

    let t = 0;
    const inactive = new AuthArcanaVerifier({
      issuer: "https://auth.arcanada.ai",
      jwksUri: "https://auth.arcanada.ai/jwks",
      audience: "pages-arcana",
      localJwks,
      introspectionUrl: "https://auth.example/introspect",
      now: () => t,
      fetchFn: (async () => {
        calls++;
        return new Response(JSON.stringify({ active: false }), { status: 200 });
      }) as unknown as typeof fetch
    });
    calls = 0;
    for (let i = 0; i < 5; i++) {
      await expect(inactive.verifyAuthorizationHeader("Bearer arc_pat_guess2")).rejects.toMatchObject({ code: "AUTH_TOKEN_INACTIVE" });
    }
    expect(calls).toBe(1);
    t = 31_000;
    await expect(inactive.verifyAuthorizationHeader("Bearer arc_pat_guess2")).rejects.toThrow();
    expect(calls).toBe(2);
  });

  it("logs security events as structured lines with no bearer token or share token", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      }
    });
    const logger = { ...(loggerOptions("info") as object), stream } as Parameters<typeof createApiApp>[0]["logger"];
    const { app, config, store, verifier, metrics } = makeApp({}, logger);
    const token = await mint("user-a");
    // Joined at run time: a whole bearer literal here trips the public-repository secret sweep.
    const rejectedToken = ["not-a-real-token-", "SECRET1"].join("");
    await app.inject({ method: "GET", url: "/api/v1/pages", headers: { authorization: `Bearer ${rejectedToken}` } });
    const id = await createPage(app, token);
    const share = await app.inject({ method: "POST", url: `/api/v1/pages/${id}/share`, headers: { authorization: `Bearer ${token}` }, payload: { visibility: "unlisted" } });
    const shareUrl: string = share.json().links.unlisted;
    await app.inject({ method: "DELETE", url: `/api/v1/pages/${id}?token=SECRET2`, headers: { authorization: `Bearer ${token}`, "content-type": "text/plain" }, payload: "" });

    const renderer = createRendererApp({ config, store, verifier, metrics, cache: new RenderCache(10), logger });
    const sharePath = new URL(shareUrl).pathname;
    await renderer.inject({ method: "GET", url: sharePath });
    await renderer.inject({ method: "GET", url: `${sharePath}/extra/segment` });
    await app.inject({ method: "GET", url: "/api/v1/nope?token=SECRET3", headers: { authorization: `Bearer ${token}` } });
    await app.inject({ method: "GET", url: "/nope/SECRET4" });

    const all = lines.join("");
    const events = lines.map((l) => JSON.parse(l)).filter((l) => l.event === "pages_security").map((l) => l.action);
    expect(events).toEqual(expect.arrayContaining(["auth_denied", "page_created", "page_sharing_changed", "page_deleted"]));
    expect(all).not.toContain("SECRET1");
    expect(all).not.toContain("SECRET2");
    expect(all).not.toContain("SECRET3");
    expect(all).not.toContain("SECRET4");
    expect(all).not.toContain(token);
    const secretSegment = sharePath.split("/").filter(Boolean).pop()!;
    expect(all).not.toContain(secretSegment);
    expect(redactPath("/v/abc123/e/1/assets/as_1?x=1")).toBe("/v/[redacted]/[redacted]/[redacted]/[redacted]/[redacted]");
    expect(redactPath("/Ab3dE6gH")).toBe("/[redacted]");
    expect(redactPath("/api/v1/pages/pg_1?token=x")).toBe("/api/v1/pages/pg_1");
  });

  it("purge queue unit: dedupes, splits at 100 URLs, spaces calls", async () => {
    const sent: Array<{ at: number; n: number }> = [];
    const q = new PurgeQueue({
      minIntervalMs: 40,
      gatherMs: 5,
      send: async (urls) => {
        sent.push({ at: Date.now(), n: urls.length });
        return true;
      }
    });
    const urls = Array.from({ length: 250 }, (_, i) => `https://r/${i}`);
    const results = await Promise.all([q.enqueue(urls), q.enqueue(urls.slice(0, 50)), q.enqueue(urls.slice(200))]);
    expect(results).toEqual(["purged", "purged", "purged"]);
    expect(sent.map((s) => s.n)).toEqual([100, 100, 50]);
    for (let i = 1; i < sent.length; i++) expect(sent[i]!.at - sent[i - 1]!.at).toBeGreaterThanOrEqual(35);
  });
});
