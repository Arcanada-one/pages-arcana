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

describe("PA-05 C126/C261/C125: producer-owned versioned Custodium personal entitlement read", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-c126-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "c126-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string) {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "c126-test-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it("enforces auth, pages:read, closed allowlist envelope (C261), two-user isolation, over-cap clamping, expiry freshness (C125), and legacy compatibility", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "run-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://render.arcanada.page",
      PILOT_ALLOWED_SUBJECTS: "user-A,user-B",
      MAX_ACTIVE_PAGES_PER_ACCOUNT: "2",
      MAX_ACTIVE_PAGES_EXTENDED: "2"
    });
    const store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();

    const baseTime = 1_800_000_000_000;
    let fakeNow = baseTime;
    const api = createApiApp({
      config,
      store,
      verifier,
      metrics,
      now: () => fakeNow
    });

    try {
      // 1. Unauthenticated request refused
      const unauth = await api.inject({ method: "GET", url: "/api/v1/custodium/entitlement" });
      expect(unauth.statusCode).toBe(401);

      // 2. Missing pages:read scope refused before counting/release
      const writeOnlyToken = await mint("user-A", "pages:write");
      const noRead = await api.inject({
        method: "GET",
        url: "/api/v1/custodium/entitlement",
        headers: { authorization: `Bearer ${writeOnlyToken}` }
      });
      expect(noRead.statusCode).toBe(403);

      // Seed pages for user-A (2 pages expiring at +1d and +2d) and user-B (3 pages over cap 2)
      store.createPage({
        ownerSub: "user-A",
        title: "A Page 1",
        archetype: "report",
        html: "<p>A1</p>",
        css: "",
        ttlDays: 1,
        now: baseTime
      });
      store.createPage({
        ownerSub: "user-A",
        title: "A Page 2",
        archetype: "report",
        html: "<p>A2</p>",
        css: "",
        ttlDays: 2,
        now: baseTime
      });
      // Seed 3 pages for user-B directly (using a temporarily higher config cap to test over-cap clamping)
      const seedConfig = loadConfig({
        DATA_DIR: dataDir,
        MAX_ACTIVE_PAGES_PER_ACCOUNT: "5"
      });
      const seedStore = new PagesStore(seedConfig);
      try {
        for (let i = 1; i <= 3; i += 1) {
          seedStore.createPage({
            ownerSub: "user-B",
            title: `B Page ${i}`,
            archetype: "report",
            html: `<p>B${i}</p>`,
            css: "",
            ttlDays: 5,
            now: baseTime
          });
        }
      } finally {
        seedStore.close();
      }

      const tokenA = await mint("user-A", "pages:read");
      const tokenB = await mint("user-B", "pages:read");

      // 3. Authenticated user-A gets exact closed allowlist shape + no-store; ignores caller-supplied sub hints
      const resA1 = await api.inject({
        method: "GET",
        url: "/api/v1/custodium/entitlement?sub=user-B",
        headers: { authorization: `Bearer ${tokenA}`, "x-sub": "user-B" }
      });
      expect(resA1.statusCode).toBe(200);
      expect(String(resA1.headers["cache-control"])).toContain("no-store");
      expect(String(resA1.headers["vary"])).toContain("Authorization");
      const bodyA1 = resA1.json();

      // Exact closed allowlist keys at every level (C261)
      expect(Object.keys(bodyA1).sort()).toEqual(["entitlement", "schema", "sub", "usage"]);
      expect(Object.keys(bodyA1.entitlement).sort()).toEqual(["limits", "sub", "tier"]);
      expect(Object.keys(bodyA1.entitlement.limits).sort()).toEqual(["maxActivePagesPerAccount"]);
      expect(Object.keys(bodyA1.usage).sort()).toEqual(["activePages", "remainingPages"]);

      expect(bodyA1).toEqual({
        schema: "pages.custodium-entitlement/1",
        sub: "user-A",
        entitlement: {
          sub: "user-A",
          tier: "free_pilot",
          limits: { maxActivePagesPerAccount: 2 }
        },
        usage: { activePages: 2, remainingPages: 0 }
      });

      // 4. Authenticated user-B gets root sub=user-B and over-cap clamping (activePages=3, remainingPages=0)
      const resB = await api.inject({
        method: "GET",
        url: "/api/v1/custodium/entitlement",
        headers: { authorization: `Bearer ${tokenB}` }
      });
      expect(resB.statusCode).toBe(200);
      expect(String(resB.headers["cache-control"])).toContain("no-store");
      expect(resB.json()).toEqual({
        schema: "pages.custodium-entitlement/1",
        sub: "user-B",
        entitlement: {
          sub: "user-B",
          tier: "free_pilot",
          limits: { maxActivePagesPerAccount: 2 }
        },
        usage: { activePages: 3, remainingPages: 0 }
      });

      // 5. Controlled future expiry changes usage for user-A without any write between reads (C125)
      fakeNow = baseTime + 24 * 60 * 60 * 1000 + 1000; // +1 day + 1s: A Page 1 expired
      const resA2 = await api.inject({
        method: "GET",
        url: "/api/v1/custodium/entitlement",
        headers: { authorization: `Bearer ${tokenA}` }
      });
      expect(resA2.statusCode).toBe(200);
      expect(resA2.json().usage).toEqual({ activePages: 1, remainingPages: 1 });

      fakeNow = baseTime + 2 * 24 * 60 * 60 * 1000 + 1000; // +2 days + 1s: A Page 2 expired
      const resA3 = await api.inject({
        method: "GET",
        url: "/api/v1/custodium/entitlement",
        headers: { authorization: `Bearer ${tokenA}` }
      });
      expect(resA3.statusCode).toBe(200);
      expect(resA3.json().usage).toEqual({ activePages: 0, remainingPages: 2 });

      // 6. Legacy /api/v1/entitlement remains compatible and unchanged
      const legacy = await api.inject({
        method: "GET",
        url: "/api/v1/entitlement",
        headers: { authorization: `Bearer ${tokenA}` }
      });
      expect(legacy.statusCode).toBe(200);
      const legacyBody = legacy.json();
      expect(legacyBody.sub).toBeUndefined();
      expect(legacyBody.entitlement.sub).toBe("user-A");
      expect(legacyBody.entitlement.staffPrivilegesGranted).toBe(false);
    } finally {
      store.close();
    }
  });
});
