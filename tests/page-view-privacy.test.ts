import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const OWNER = "privacy-owner";
const VISITOR = {
  "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
  "x-forwarded-for": "203.0.113.10",
  "cf-ipcountry": "TR",
  referer: "https://mail.example/inbox/42"
};

/**
 * Wired as in production (Google settings present, no injected sender), with the
 * global fetch replaced: whatever the service tries to send anywhere is recorded.
 */
describe("opening a published page sends nothing to a third party", () => {
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  let tmp: string;
  let store: PagesStore;
  let api: ReturnType<typeof createApiApp>;
  let renderer: ReturnType<typeof createRendererApp>;
  let outbound: string[];

  beforeAll(async () => {
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    localJwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "privacy-key", alg: "EdDSA" }] };
  });

  beforeEach(() => {
    outbound = [];
    vi.stubGlobal("fetch", async (input: unknown, init?: RequestInit) => {
      outbound.push(`${String(input)} ${String(init?.body ?? "")}`);
      return new Response(null, { status: 204 });
    });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pages-privacy-"));
    const config = loadConfig({
      DATA_DIR: tmp,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page",
      PILOT_ALLOWED_SUBJECTS: OWNER,
      GA4_MEASUREMENT_ID: "G-TEST123456",
      GA4_API_SECRET: "test-only"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(10);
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

  async function bearer(sub: string) {
    const token = await new SignJWT({ sub, scope: "pages:read pages:write pages:share" })
      .setProtectedHeader({ alg: "EdDSA", kid: "privacy-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    return { authorization: `Bearer ${token}` };
  }

  async function createPage() {
    const res = await api.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: await bearer(OWNER),
      payload: { title: "Confidential title", html: "<p>Body</p>", css: "" }
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string };
  }

  async function share(id: string, visibility: string) {
    return api.inject({
      method: "POST",
      url: `/api/v1/pages/${id}/share`,
      headers: await bearer(OWNER),
      payload: { visibility }
    });
  }

  async function views(id: string) {
    return (await api.inject({ method: "GET", url: `/api/v1/pages/${id}`, headers: await bearer(OWNER) })).json().viewCount;
  }

  /** The sender this replaces did not await its request, so give a pending one time to show up. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("unlisted: no request on a fresh or a cached view; the local counter still counts both", async () => {
    const page = await createPage();
    const { shortCode } = (await share(page.id, "unlisted")).json();
    for (let i = 0; i < 2; i++) {
      expect((await renderer.inject({ method: "GET", url: `/${shortCode}`, headers: VISITOR })).statusCode).toBe(200);
    }
    await settle();
    expect(outbound).toEqual([]);
    expect(await views(page.id)).toBe(2);
  });

  it("private: no request when the owner previews the page", async () => {
    const page = await createPage();
    const res = await renderer.inject({
      method: "GET",
      url: `/p/${page.id}`,
      headers: { ...VISITOR, ...(await bearer(OWNER)) }
    });
    expect(res.statusCode).toBe(200);
    await settle();
    expect(outbound).toEqual([]);
  });

  it("named users: another signed-in user is refused a private page, may open the unlisted link, and neither is reported", async () => {
    const page = await createPage();
    const friend = { ...VISITOR, ...(await bearer("named-friend")) };
    expect((await renderer.inject({ method: "GET", url: `/p/${page.id}`, headers: friend })).statusCode).toBe(403);
    const { shortCode } = (await share(page.id, "unlisted")).json();
    expect((await renderer.inject({ method: "GET", url: `/${shortCode}`, headers: friend })).statusCode).toBe(200);
    await settle();
    expect(outbound).toEqual([]);
  });

  it("public: the visibility does not exist, so no page can be reported as public", async () => {
    const page = await createPage();
    for (const visibility of ["public", "discoverable"]) {
      const res = await share(page.id, visibility);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("DEFERRED_FEATURE");
    }
    await settle();
    expect(outbound).toEqual([]);
  });

  it("revoked: the old link answers 404 and is not reported", async () => {
    const page = await createPage();
    const { shortCode } = (await share(page.id, "unlisted")).json();
    await share(page.id, "private");
    expect((await renderer.inject({ method: "GET", url: `/${shortCode}`, headers: VISITOR })).statusCode).toBe(404);
    await settle();
    expect(outbound).toEqual([]);
  });
});
