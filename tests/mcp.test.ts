import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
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
import { createTokenCommandSource, handleMcpJsonRpc, jwtSecondsLeft } from "../mcp/server.js";
import { CustodiumPagesAdapter } from "../mcp/custodium-adapter.js";
import type { PagesHttpClient } from "../mcp/tools.js";

describe("PA-05 Custodium MCP tools, capability adapter, and agent guidance", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  let store: PagesStore;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-pa05-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "mcp-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    store?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string) {
    return new SignJWT({ sub, scope, azp: "custodium-agent-gateway" })
      .setProtectedHeader({ alg: "EdDSA", kid: "mcp-test-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  function buildInjectClient(api: ReturnType<typeof createApiApp>, token: string): PagesHttpClient {
    return {
      async request({ method, path: reqPath, body }) {
        const res = await api.inject({
          method,
          url: reqPath,
          headers: { authorization: `Bearer ${token}` },
          payload: body as Record<string, unknown> | undefined
        });
        return { status: res.statusCode, json: res.json() };
      }
    };
  }

  it("handles MCP JSON-RPC initialize, tools/list, and tools/call lifecycle end-to-end", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "mcp-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "http://127.0.0.1:3810",
      RENDERER_ORIGIN: "http://127.0.0.1:3811",
      PILOT_ALLOWED_SUBJECTS: "mcp-user-1"
    });
    store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(50);
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache });

    const token = await mint("mcp-user-1", "pages:read pages:write pages:share");
    const client = buildInjectClient(api, token);

    const init = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 1, method: "initialize" }, client);
    expect(init?.result).toMatchObject({ serverInfo: { name: "pages-arcana-mcp" } });

    const list = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, client);
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toContain("pages.create");
    expect(tools.map((t) => t.name)).toContain("pages.revoke");

    // Reject credential smuggling in tool inputs
    const smuggle = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "pages.list", arguments: { token: "raw-secret" } }
      },
      client
    );
    expect((smuggle?.result as { isError: boolean }).isError).toBe(true);

    // Create -> Share -> Render -> Revoke via Custodium adapter
    const adapter = new CustodiumPagesAdapter(client);
    const found = adapter.search("create");
    expect(found.some((c) => c.operation_id === "pages.create")).toBe(true);

    const createDesc = adapter.describe("pages.create")!;
    const shareDesc = adapter.describe("pages.share")!;
    const revokeDesc = adapter.describe("pages.revoke")!;

    // Wrong digest rejected
    const badDigest = await adapter.execute({
      operation_id: "pages.create",
      contract_digest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      input: { title: "Bad", html: "<p>no</p>" }
    });
    expect(badDigest.ok).toBe(false);

    const created = await adapter.execute({
      operation_id: "pages.create",
      contract_digest: createDesc.contract_digest,
      input: {
        title: "MCP Prototype",
        archetype: "prototype",
        html: "<details open><summary>Panel</summary><p>Zero-JS prototype</p></details>"
      }
    });
    expect(created.ok).toBe(true);
    const pageId = (created.result as { id: string }).id;

    const shared = await adapter.execute({
      operation_id: "pages.share",
      contract_digest: shareDesc.contract_digest,
      input: { pageId, visibility: "unlisted" }
    });
    expect(shared.ok).toBe(true);
    const unlistedUrl = (shared.result as { links: { unlisted: string } }).links.unlisted;

    const view = await renderer.inject({ method: "GET", url: `${new URL(unlistedUrl).pathname}?frame=1` });
    expect(view.statusCode).toBe(200);
    expect(view.body).toContain("Zero-JS prototype");

    const revoked = await adapter.execute({
      operation_id: "pages.revoke",
      contract_digest: revokeDesc.contract_digest,
      input: { pageId }
    });
    expect(revoked.ok).toBe(true);

    const afterRevoke = await renderer.inject({ method: "GET", url: new URL(unlistedUrl).pathname });
    expect(afterRevoke.statusCode).toBe(404);
  });

  it("ships a SHA-256 verified custodium.library-package/1 manifest and all 4 agent guidance documents", async () => {
    const pkgDir = path.join(process.cwd(), "mcp", "custodium-package");
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, "library-package.json"), "utf8"));
    expect(manifest.schema).toBe("custodium.library-package/1");
    expect(manifest.runtime).toEqual({ profile: "pure-step/1", abi: "step(input,state)" });

    for (const item of manifest.source_closure) {
      const buf = fs.readFileSync(path.join(pkgDir, item.path));
      const actualSha = crypto.createHash("sha256").update(buf).digest("hex");
      expect(actualSha).toBe(item.sha256);
      expect(buf.length).toBe(item.bytes);
    }

    // Verify all 4 archetype guides exist
    for (const guide of ["README.md", "dashboards.md", "reports.md", "infographics.md", "prototypes.md"]) {
      expect(fs.existsSync(path.join(process.cwd(), "docs", "agent-guidance", guide))).toBe(true);
    }
  });
});

describe("PAGES_TOKEN_COMMAND source", () => {
  const jwtWithExp = (exp: number) =>
    `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

  it("caches a token until 60 s before expiry, then runs the command again", async () => {
    let now = 1_000_000_000_000;
    const issued: string[] = [];
    const run = async () => {
      const t = jwtWithExp(Math.floor(now / 1000) + 300);
      issued.push(t);
      return `${t}\n`;
    };
    const source = createTokenCommandSource("ignored", run, () => now);
    const first = await source();
    expect(await source()).toBe(first);
    expect(issued).toHaveLength(1);
    now += 241_000; // 59 s left
    const second = await source();
    expect(issued).toHaveLength(2);
    expect(second).toBe(issued[1]);
  });

  it("treats a token without exp as expired", () => {
    expect(jwtSecondsLeft("not-a-jwt")).toBe(0);
  });
});
