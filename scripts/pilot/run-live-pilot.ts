import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createFetchPagesClient } from "../../mcp/server.js";
import { CustodiumPagesAdapter } from "../../mcp/custodium-adapter.js";
import { SERVICE_VERSION } from "../../src/version.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

export interface LiveScenarioResult {
  id: string;
  description: string;
  verdict: "PASS" | "FAIL";
  durationMs: number;
  details: string;
}

export async function runLivePilot(): Promise<void> {
  const startedAt = new Date().toISOString();
  const apiOrigin = (process.env.LIVE_API_ORIGIN ?? "https://pages.arcanada.ai").replace(/\/+$/, "");
  const rendererOrigin = (process.env.LIVE_RENDERER_ORIGIN ?? "https://pages-render.arcanada.ai").replace(/\/+$/, "");
  const authIssuer = (process.env.AUTH_ISSUER ?? "https://auth.arcanada.ai").replace(/\/+$/, "");
  const pilotToken = process.env.LIVE_PILOT_TOKEN ?? "";
  const opsToken = process.env.LIVE_OPS_TOKEN ?? "";
  const staffDenialEvidence = process.env.LIVE_AUTH_SCOPE_DENIAL_EVIDENCE ?? "";
  // Pre-admission runs expect the public beta flag off; post-admission smoke runs set LIVE_EXPECT_PUBLIC_BETA=true.
  const expectPublicBeta = process.env.LIVE_EXPECT_PUBLIC_BETA === "true";

  if (!pilotToken || !opsToken) {
    throw new Error("PILOT_LIVE_MODE=true requires LIVE_PILOT_TOKEN and LIVE_OPS_TOKEN from live auth.arcanada.ai");
  }

  const results: LiveScenarioResult[] = [];
  const createdPageIds: string[] = [];
  let deployedCommit = "unknown";
  let liveEdgePurgeVerified = false;
  let liveAuthVerified = false;

  async function apiFetch(reqPath: string, init: RequestInit = {}, token?: string) {
    const headers: Record<string, string> = {
      accept: "application/json",
      ...(init.headers as Record<string, string> | undefined)
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (init.body && !headers["content-type"]) headers["content-type"] = "application/json";
    return fetch(`${apiOrigin}${reqPath}`, { ...init, headers, signal: AbortSignal.timeout(15000) });
  }

  async function runScenario(id: string, description: string, fn: () => Promise<string>) {
    const t0 = performance.now();
    try {
      const details = await fn();
      results.push({
        id,
        description,
        verdict: "PASS",
        durationMs: Number((performance.now() - t0).toFixed(2)),
        details
      });
    } catch (err) {
      results.push({
        id,
        description,
        verdict: "FAIL",
        durationMs: Number((performance.now() - t0).toFixed(2)),
        details: err instanceof Error ? err.message : String(err)
      });
    }
  }

  // Probe live Auth Arcana JWKS and OIDC discovery
  const jwksResp = await fetch(`${authIssuer}/.well-known/jwks.json`, { signal: AbortSignal.timeout(10000) });
  assert.equal(jwksResp.status, 200);
  const jwksBody = (await jwksResp.json()) as { keys?: Array<{ alg?: string }> };
  const authArcanaJwksProbe = {
    status: "REACHABLE_COMPATIBLE",
    alg: jwksBody.keys?.[0]?.alg ?? null,
    keyCount: jwksBody.keys?.length ?? 0
  };

  const discResp = await fetch(`${authIssuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10000) });
  assert.equal(discResp.status, 200);
  const discBody = (await discResp.json()) as { scopes_supported?: string[] };
  const supportedScopes = new Set(discBody.scopes_supported ?? []);

  try {
    // L01: Dual-origin HTTPS TLS, health, ready, landing stub
    await runScenario(
      "L01_live_dual_origin_tls_and_health",
      "Verify live HTTPS TLS, health, readiness, and distinct origins on pages.arcanada.ai and pages-render.arcanada.ai",
      async () => {
        assert.notEqual(new URL(apiOrigin).origin, new URL(rendererOrigin).origin);
        const [apiHealthRes, apiReadyRes, renHealthRes, renReadyRes, landingRes] = await Promise.all([
          fetch(`${apiOrigin}/health`, { signal: AbortSignal.timeout(10000) }),
          fetch(`${apiOrigin}/ready`, { signal: AbortSignal.timeout(10000) }),
          fetch(`${rendererOrigin}/health`, { signal: AbortSignal.timeout(10000) }),
          fetch(`${rendererOrigin}/ready`, { signal: AbortSignal.timeout(10000) }),
          fetch(`${apiOrigin}/`, { signal: AbortSignal.timeout(10000) })
        ]);
        assert.equal(apiHealthRes.status, 200);
        assert.equal(apiReadyRes.status, 200);
        assert.equal(renHealthRes.status, 200);
        assert.equal(renReadyRes.status, 200);
        assert.equal(landingRes.status, 200);

        const apiHealth = (await apiHealthRes.json()) as { status: string; role: string; commit: string; publicBetaUploadsEnabled: boolean };
        const apiReady = (await apiReadyRes.json()) as { status: string; rendererOrigin: string; cachePurgeHookConfigured: boolean; commit: string };
        const renHealth = (await renHealthRes.json()) as { status: string; role: string; commit: string; origin: string };
        assert.equal(apiHealth.status, "ok");
        assert.equal(apiHealth.role, "api");
        assert.equal(renHealth.status, "ok");
        assert.equal(renHealth.role, "renderer");
        assert.equal(apiHealth.commit, renHealth.commit);
        assert.match(apiHealth.commit, /^[0-9a-f]{40}$/);
        assert.equal(apiReady.rendererOrigin, rendererOrigin);
        assert.equal(apiReady.cachePurgeHookConfigured, true);
        assert.equal(apiHealth.publicBetaUploadsEnabled, expectPublicBeta);
        assert.ok((apiHealthRes.headers.get("strict-transport-security") ?? "").includes("max-age="));
        assert.ok((renHealthRes.headers.get("strict-transport-security") ?? "").includes("max-age="));
        assert.ok((renHealthRes.headers.get("content-security-policy") ?? "").includes("sandbox"));
        const landingHtml = await landingRes.text();
        assert.ok(landingHtml.includes("Pages Arcana"));
        deployedCommit = apiHealth.commit;
        return `commit=${deployedCommit.slice(0, 12)}, api=200, renderer=200, hsts=present, purgeHook=true, publicBeta=${String(apiHealth.publicBetaUploadsEnabled)}`;
      }
    );

    // L02: Live Auth Arcana OIDC scopes, real EdDSA JWT entitlement, and staff-privilege denial
    await runScenario(
      "L02_live_auth_arcana_entitlement_and_staff_denial",
      "Verify live auth.arcanada.ai scopes, real EdDSA JWT acceptance, and strict staff/ops privilege denial",
      async () => {
        for (const s of ["pages:read", "pages:write", "pages:share", "pages:ops.read"]) {
          assert.ok(supportedScopes.has(s), `Missing scope in auth.arcanada.ai discovery: ${s}`);
        }
        const noAuth = await apiFetch("/api/v1/pages");
        assert.equal(noAuth.status, 401);

        const entRes = await apiFetch("/api/v1/entitlement", {}, pilotToken);
        assert.equal(entRes.status, 200);
        const entBody = (await entRes.json()) as { entitlement: { staffPrivilegesGranted: boolean; scopes: string[]; uploadsAdmitted: boolean } };
        assert.equal(entBody.entitlement.staffPrivilegesGranted, false);
        assert.equal(entBody.entitlement.uploadsAdmitted, true);
        assert.ok(entBody.entitlement.scopes.includes("pages:write"));
        assert.ok(!entBody.entitlement.scopes.includes("pages:ops.read"));

        // Pilot publishing token MUST be denied /api/v1/metrics (403)
        const deniedMetrics = await apiFetch("/api/v1/metrics", {}, pilotToken);
        assert.equal(deniedMetrics.status, 403);

        // Dedicated ops M2M token MUST succeed on /api/v1/metrics (200) and be denied page creation (403)
        const opsMetrics = await apiFetch("/api/v1/metrics", {}, opsToken);
        assert.equal(opsMetrics.status, 200);
        const opsWriteDenied = await apiFetch(
          "/api/v1/pages",
          { method: "POST", body: JSON.stringify({ title: "Ops Write Must Fail", html: "<p>no</p>" }) },
          opsToken
        );
        assert.equal(opsWriteDenied.status, 403);

        liveAuthVerified = true;
        return `discovery_scopes=4/4, pilot_entitlement=200(staff=false), pilot_metrics=403, ops_metrics=200, ops_write=403${staffDenialEvidence ? `, ${staffDenialEvidence}` : ""}`;
      }
    );

    // L03: Live Dashboard + raster PNG + private preview + unlisted dual-origin render + cookie isolation
    let sharedPageId = "";
    let sharedUnlistedUrl = "";
    let sharedAssetUrl = "";
    await runScenario(
      "L03_live_dashboard_asset_and_dual_origin_render",
      "Publish dashboard + PNG asset via pages.arcanada.ai and verify isolated rendering + cookie stripping on pages-render.arcanada.ai",
      async () => {
        const createRes = await apiFetch(
          "/api/v1/pages",
          {
            method: "POST",
            body: JSON.stringify({
              title: "Live Production Pilot Dashboard",
              archetype: "dashboard",
              html: `<header><h1>Live Pilot <pa-badge tone="success">Active</pa-badge></h1></header>
                <pa-kpi-grid columns="2">
                  <pa-metric label="Isolation" value="Dual-Origin" tone="positive"></pa-metric>
                  <pa-metric label="User JS" value="0" tone="positive"></pa-metric>
                </pa-kpi-grid>
                <img src="assets/pixel.png" alt="pixel">
                <script>alert("must-be-stripped")</script>
                <a href="javascript:alert(1)">bad</a>`,
              css: "header h1 { color: #f8fafc; } @import url('https://evil.example/a.css');"
            })
          },
          pilotToken
        );
        assert.equal(createRes.status, 201);
        const page = (await createRes.json()) as { id: string; visibility: string; links: { privatePreview: string } };
        createdPageIds.push(page.id);
        sharedPageId = page.id;
        assert.equal(page.visibility, "private");
        assert.ok(page.links.privatePreview.startsWith(rendererOrigin));

        const assetRes = await apiFetch(
          `/api/v1/pages/${page.id}/assets`,
          {
            method: "POST",
            body: JSON.stringify({
              filename: "pixel.png",
              mimeType: "image/png",
              contentBase64: TINY_PNG.toString("base64")
            })
          },
          pilotToken
        );
        assert.equal(assetRes.status, 201);

        // Private preview requires Bearer token and sets private no-store
        const privUnauth = await fetch(page.links.privatePreview, { signal: AbortSignal.timeout(10000) });
        assert.equal(privUnauth.status, 401);
        const privAuth = await fetch(page.links.privatePreview, {
          headers: { authorization: `Bearer ${pilotToken}` },
          signal: AbortSignal.timeout(10000)
        });
        assert.equal(privAuth.status, 200);
        assert.match(privAuth.headers.get("cache-control") ?? "", /no-store/);

        // Share unlisted
        const shareRes = await apiFetch(
          `/api/v1/pages/${page.id}/share`,
          { method: "POST", body: JSON.stringify({ visibility: "unlisted" }) },
          pilotToken
        );
        assert.equal(shareRes.status, 200);
        const shared = (await shareRes.json()) as { links: { unlisted: string }; assets: Array<{ unlistedAssetUrl: string }> };
        sharedUnlistedUrl = shared.links.unlisted;
        sharedAssetUrl = shared.assets[0]!.unlistedAssetUrl;
        assert.ok(sharedUnlistedUrl.startsWith(`${rendererOrigin}/v/`));
        assert.ok(sharedAssetUrl.startsWith(`${rendererOrigin}/v/`));

        // Fetch unlisted view with forged Cookie header — verify zero-JS sanitization, sandbox CSP, and no Set-Cookie
        const viewRes = await fetch(sharedUnlistedUrl, {
          headers: { cookie: "arc_session=forged-admin-cookie" },
          signal: AbortSignal.timeout(10000)
        });
        assert.equal(viewRes.status, 200);
        assert.equal(viewRes.headers.get("set-cookie"), null);
        const csp = viewRes.headers.get("content-security-policy") ?? "";
        assert.ok(csp.includes("script-src 'none'"));
        assert.ok(csp.includes("sandbox"));
        const html = await viewRes.text();
        assert.ok(html.includes("pa-kpi-grid"));
        assert.ok(!html.includes("<script"));
        assert.ok(!html.includes("javascript:"));
        assert.ok(!html.includes("@import"));

        const assetViewRes = await fetch(sharedAssetUrl, { signal: AbortSignal.timeout(10000) });
        assert.equal(assetViewRes.status, 200);
        assert.equal(assetViewRes.headers.get("content-type"), "image/png");
        return `page=${page.id}, unlisted=200, asset=200, xss_stripped=true, set_cookie=null`;
      }
    );

    // L04: Live revocation + media invalidation + Cloudflare edge cache purge
    await runScenario(
      "L04_live_revocation_and_edge_cache_purge",
      "Revoke live unlisted page and verify immediate 404 on HTML + asset plus live Cloudflare edge cache purge success",
      async () => {
        const beforeMetrics = (await (await apiFetch("/api/v1/metrics", {}, opsToken)).json()) as {
          runtime: { counters: Record<string, number> };
        };
        const beforePurgeOk = beforeMetrics.runtime.counters.cache_purge_hook_ok ?? 0;

        const revokeRes = await apiFetch(`/api/v1/pages/${sharedPageId}/revoke`, { method: "POST" }, pilotToken);
        assert.equal(revokeRes.status, 200);

        const postView = await fetch(sharedUnlistedUrl, { signal: AbortSignal.timeout(10000) });
        assert.equal(postView.status, 404);
        const postAsset = await fetch(sharedAssetUrl, { signal: AbortSignal.timeout(10000) });
        assert.equal(postAsset.status, 404);

        const afterMetrics = (await (await apiFetch("/api/v1/metrics", {}, opsToken)).json()) as {
          runtime: { counters: Record<string, number> };
        };
        const afterPurgeOk = afterMetrics.runtime.counters.cache_purge_hook_ok ?? 0;
        assert.ok(afterPurgeOk > beforePurgeOk, `Expected cache_purge_hook_ok to increment (${beforePurgeOk} -> ${afterPurgeOk})`);
        liveEdgePurgeVerified = true;
        return `post_revoke_html=404, post_revoke_asset=404, cf_edge_purge_ok=${beforePurgeOk}->${afterPurgeOk}`;
      }
    );

    // L05: Live raster SVG spoofing refusal & deferred features refusal
    await runScenario(
      "L05_live_svg_refusal_and_deferred_guards",
      "Verify live API rejects SVG disguised as PNG (415) and deferred password/discoverable options (400)",
      async () => {
        const svgRes = await apiFetch(
          `/api/v1/pages/${sharedPageId}/assets`,
          {
            method: "POST",
            body: JSON.stringify({
              filename: "bad.png",
              mimeType: "image/png",
              contentBase64: Buffer.from("<svg onload=alert(1)></svg>").toString("base64")
            })
          },
          pilotToken
        );
        assert.equal(svgRes.status, 415);

        const pwdRes = await apiFetch(
          "/api/v1/pages",
          { method: "POST", body: JSON.stringify({ title: "Deferred", html: "<p>x</p>", password: "secret" }) },
          pilotToken
        );
        assert.equal(pwdRes.status, 400);
        return "svg_spoof=415, password_deferred=400";
      }
    );

    // L06: Live Custodium MCP round-trip over https://pages.arcanada.ai
    await runScenario(
      "L06_live_custodium_mcp_roundtrip",
      "Execute Custodium MCP search -> describe -> execute (create, share, render, revoke, delete) against live HTTPS origins",
      async () => {
        const client = createFetchPagesClient({
          apiOrigin,
          getAccessToken: () => pilotToken
        });
        const adapter = new CustodiumPagesAdapter(client);
        const hits = adapter.search("pages");
        assert.ok(hits.length >= 8);

        const cDesc = adapter.describe("pages.create")!;
        const sDesc = adapter.describe("pages.share")!;
        const rDesc = adapter.describe("pages.revoke")!;
        const dDesc = adapter.describe("pages.delete")!;

        const cRes = await adapter.execute({
          operation_id: "pages.create",
          contract_digest: cDesc.contract_digest,
          input: { title: "Live MCP Verification", archetype: "report", html: "<pa-callout tone=\"info\" title=\"Live\">Verified via MCP</pa-callout>" }
        });
        assert.equal(cRes.ok, true);
        const pageId = (cRes.result as { id: string }).id;
        createdPageIds.push(pageId);

        const sRes = await adapter.execute({
          operation_id: "pages.share",
          contract_digest: sDesc.contract_digest,
          input: { pageId, visibility: "unlisted" }
        });
        assert.equal(sRes.ok, true);
        const unlisted = (sRes.result as { links: { unlisted: string } }).links.unlisted;
        assert.equal((await fetch(unlisted, { signal: AbortSignal.timeout(10000) })).status, 200);

        const rRes = await adapter.execute({
          operation_id: "pages.revoke",
          contract_digest: rDesc.contract_digest,
          input: { pageId }
        });
        assert.equal(rRes.ok, true);
        assert.equal((await fetch(unlisted, { signal: AbortSignal.timeout(10000) })).status, 404);

        const dRes = await adapter.execute({
          operation_id: "pages.delete",
          contract_digest: dDesc.contract_digest,
          input: { pageId }
        });
        assert.equal(dRes.ok, true);
        return `custodium_ops=${hits.length}, page=${pageId}, live_render_revoke_delete=verified`;
      }
    );

    const finalMetrics = (await (await apiFetch("/api/v1/metrics", {}, opsToken)).json()) as Record<string, unknown>;
    const passed = results.filter((r) => r.verdict === "PASS").length;
    const total = results.length;
    const finishedAt = new Date().toISOString();

    const evidence = {
      schema: "PagesArcanaLivePilotEvidence/v1",
      version: SERVICE_VERSION,
      deployedCommit,
      startedAt,
      finishedAt,
      environment: "production-dual-origin-https",
      origins: { apiOrigin, rendererOrigin, authIssuer },
      authArcanaJwksProbe,
      liveAuthVerification: {
        verdict: liveAuthVerified ? "PASS" : "FAIL",
        scopesSupportedVerified: ["pages:read", "pages:write", "pages:share", "pages:ops.read"],
        staffPrivilegeDenialVerified: liveAuthVerified
      },
      liveEdgePurgeVerified,
      summary: {
        passed,
        total,
        passRatePercent: Number(((passed / total) * 100).toFixed(2)),
        verdict: passed === total ? "PASS" : "FAIL"
      },
      scenarios: results,
      observedMetrics: finalMetrics
    };

    // LIVE_REPORTS_DIR keeps a post-admission smoke run from overwriting the admission evidence in reports/.
    const reportsDir = process.env.LIVE_REPORTS_DIR ?? path.join(process.cwd(), "reports");
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, "pilot-evidence-live.json"),
      JSON.stringify(evidence, null, 2) + "\n"
    );

    const mdLines = [
      "# Pages Arcana — Live Production Dual-Origin Pilot Report",
      "",
      `- **Executed at:** ${startedAt} to ${finishedAt}`,
      `- **Deployed commit:** \`${deployedCommit}\``,
      `- **Control API origin:** \`${apiOrigin}\``,
      `- **Isolated Renderer origin:** \`${rendererOrigin}\``,
      `- **Auth Arcana issuer:** \`${authIssuer}\` (JWKS: \`${authArcanaJwksProbe.status}\`, alg: \`${authArcanaJwksProbe.alg}\`)`,
      `- **Overall verdict:** **${evidence.summary.verdict}** (${passed}/${total} live scenarios passed)`,
      "",
      "## Live Scenario Results",
      "",
      "| Scenario | Verdict | Duration (ms) | Observed Result |",
      "|---|---|---|---|",
      ...results.map((r) => `| \`${r.id}\` | **${r.verdict}** | ${r.durationMs} | ${r.details} |`)
    ];
    fs.writeFileSync(path.join(reportsDir, "PILOT-REPORT-LIVE.md"), mdLines.join("\n") + "\n");

    console.log(`Live production pilot finished: ${passed}/${total} PASS (commit ${deployedCommit.slice(0, 12)})`);
    if (passed !== total) {
      for (const r of results.filter((x) => x.verdict === "FAIL")) {
        console.error(`FAIL ${r.id}: ${r.details}`);
      }
      process.exitCode = 1;
    }
  } finally {
    for (const id of createdPageIds) {
      await apiFetch(`/api/v1/pages/${id}`, { method: "DELETE" }, pilotToken).catch(() => {});
    }
  }
}
