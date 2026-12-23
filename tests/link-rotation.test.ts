import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";
import { executePagesMcpTool, type PagesHttpClient } from "../mcp/tools.js";

const ORIGIN = "https://arcanada.page";
const OWNER = "rotation-owner";
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface SharedPage {
  id: string;
  visibility: string;
  shortCode: string;
  shareUrl: string;
  expiresAt: string | null;
  assets: Array<{ unlistedAssetUrl: string }>;
}

/** An owner whose link leaked gets a new one in a single call: pages.share with rotateToken. */
describe("issuing a page link again", () => {
  let privateKey: KeyLike;
  let tmp: string;
  let store: PagesStore;
  let api: ReturnType<typeof createApiApp>;
  let renderer: ReturnType<typeof createRendererApp>;
  let purged: string[];

  beforeEach(async () => {
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const localJwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "rotation", alg: "EdDSA" }] };
    purged = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      purged.push(...(JSON.parse(init.body) as { files: string[] }).files);
      return new Response("{}", { status: 200 });
    });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pages-rotation-"));
    const config = loadConfig({
      DATA_DIR: tmp,
      API_ORIGIN: ORIGIN,
      RENDERER_ORIGIN: ORIGIN,
      PILOT_ALLOWED_SUBJECTS: OWNER,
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

  async function clientFor(sub: string): Promise<PagesHttpClient> {
    const token = await new SignJWT({ sub, scope: "pages:read pages:write pages:share" })
      .setProtectedHeader({ alg: "EdDSA", kid: "rotation" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    return {
      async request({ method, path: url, body }) {
        const res = await api.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}` },
          ...(body === undefined ? {} : { payload: body as object })
        });
        return { status: res.statusCode, json: res.json() };
      }
    };
  }

  async function call<T>(client: PagesHttpClient, tool: string, args: Record<string, unknown>): Promise<T> {
    const res = await executePagesMcpTool(tool, args, client);
    expect(res.isError, `${tool}: ${JSON.stringify(res.content)}`).toBe(false);
    return res.content as T;
  }

  async function open(url: string): Promise<number> {
    return (await renderer.inject({ method: "GET", url: new URL(url).pathname })).statusCode;
  }

  async function sharedPage(client: PagesHttpClient): Promise<SharedPage> {
    const { id } = await call<{ id: string }>(client, "pages.create", { title: "t", html: '<img src="assets/a.png" alt="a">' });
    await call(client, "pages.upload_asset", { pageId: id, filename: "a.png", mimeType: "image/png", contentBase64: PNG_1X1 });
    return call<SharedPage>(client, "pages.share", { pageId: id, visibility: "unlisted" });
  }

  it("closes the old link, its images and its legacy form at once, and opens the new link", async () => {
    const client = await clientFor(OWNER);
    const before = await sharedPage(client);
    const legacy = `${ORIGIN}/v/${store.getPageById(before.id)!.shareToken}`;
    const oldUrls = [before.shareUrl, before.assets[0]!.unlistedAssetUrl];
    for (const url of oldUrls) expect(await open(url)).toBe(200);
    expect(await open(legacy)).toBe(301);
    purged = [];

    const after = await call<SharedPage>(client, "pages.share", { pageId: before.id, visibility: "unlisted", rotateToken: true });

    expect(after.shortCode).not.toBe(before.shortCode);
    expect(after.id).toBe(before.id);
    expect(after.expiresAt).toBe(before.expiresAt);
    for (const url of [...oldUrls, legacy]) expect(await open(url), url).toBe(404);
    expect(await open(after.shareUrl)).toBe(200);
    expect(await open(after.assets[0]!.unlistedAssetUrl)).toBe(200);
    // the edge was told to forget every old address before the answer was sent
    expect(purged).toEqual(expect.arrayContaining([...oldUrls, legacy]));
    expect(purged).not.toContain(after.shareUrl);
  });

  it("keeps the link when rotation is not asked for", async () => {
    const client = await clientFor(OWNER);
    const before = await sharedPage(client);
    const again = await call<SharedPage>(client, "pages.share", { pageId: before.id, visibility: "unlisted" });
    expect(again.shareUrl).toBe(before.shareUrl);
    expect(await open(before.shareUrl)).toBe(200);
  });

  it("refuses to rotate another account's link", async () => {
    const before = await sharedPage(await clientFor(OWNER));
    const stranger = await executePagesMcpTool(
      "pages.share",
      { pageId: before.id, visibility: "unlisted", rotateToken: true },
      await clientFor("someone-else")
    );
    expect(stranger.isError).toBe(true);
    expect(await open(before.shareUrl)).toBe(200);
  });
});
