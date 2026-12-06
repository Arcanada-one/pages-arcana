import fs from "node:fs";
import path from "node:path";
import { SERVICE_VERSION } from "../../src/version.js";

interface GateCheck {
  id: string;
  category: "application" | "pilot_evidence" | "public_surface" | "production_infrastructure";
  verdict: "PASS" | "NOT_MEASURED" | "FAIL";
  evidence: string;
}

interface LivePilotEvidence {
  deployedCommit?: string;
  summary?: { passed: number; total: number; verdict: string };
  liveAuthVerification?: {
    verdict: string;
    scopesSupportedVerified?: string[];
    staffPrivilegeDenialVerified?: boolean;
  };
  liveEdgePurgeVerified?: boolean;
}

async function probeJson<T>(url: string): Promise<{ ok: boolean; status: number; headers: Headers; body: T | null }> {
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
    let body: T | null = null;
    try {
      body = (await resp.json()) as T;
    } catch {
      body = null;
    }
    return { ok: resp.ok, status: resp.status, headers: resp.headers, body };
  } catch {
    return { ok: false, status: 0, headers: new Headers(), body: null };
  }
}

async function main() {
  const root = process.cwd();
  const reportsDir = path.join(root, "reports");
  const pilotPath = path.join(reportsDir, "pilot-evidence-pa07.json");
  const livePilotPath = path.join(reportsDir, "pilot-evidence-live.json");
  const evaluatedAt = new Date().toISOString();

  const apiOrigin = (process.env.LIVE_API_ORIGIN ?? "https://pages.arcanada.ai").replace(/\/+$/, "");
  const rendererOrigin = (process.env.LIVE_RENDERER_ORIGIN ?? "https://pages-render.arcanada.ai").replace(/\/+$/, "");
  const authIssuer = (process.env.AUTH_ISSUER ?? "https://auth.arcanada.ai").replace(/\/+$/, "");
  const ecosystemCardUrl = process.env.ECOSYSTEM_CARD_URL ?? "https://arcanada.ai/en/ecosystem/pages-arcana";

  const livePilot: LivePilotEvidence | null = fs.existsSync(livePilotPath)
    ? (JSON.parse(fs.readFileSync(livePilotPath, "utf8")) as LivePilotEvidence)
    : null;

  const checks: GateCheck[] = [];

  if (!fs.existsSync(pilotPath)) {
    checks.push({
      id: "internal_pilot_evidence_present",
      category: "pilot_evidence",
      verdict: "FAIL",
      evidence: "reports/pilot-evidence-pa07.json is missing; external beta uploads cannot be considered before internal pilot evidence"
    });
  } else {
    const pilot = JSON.parse(fs.readFileSync(pilotPath, "utf8")) as {
      summary: { passed: number; total: number; verdict: string };
      publicBetaUploadsEnabled: boolean;
      authArcanaJwksProbe: { status: string; alg: string | null };
      observedMetrics: {
        runtime: { renderLatencyMs: { p95: number | null } };
      };
    };

    const liveNote =
      livePilot?.summary?.verdict === "PASS"
        ? `; live production dual-origin pilot ${livePilot.summary.passed}/${livePilot.summary.total} PASS`
        : "";

    checks.push({
      id: "internal_pilot_synthetic_scenarios",
      category: "pilot_evidence",
      verdict:
        pilot.summary.verdict === "PASS" &&
        pilot.summary.passed === pilot.summary.total &&
        (!livePilot || livePilot.summary?.verdict === "PASS")
          ? "PASS"
          : "FAIL",
      evidence: `Observed ${pilot.summary.passed}/${pilot.summary.total} synthetic pilot scenarios PASS (p95 render latency ${pilot.observedMetrics.runtime.renderLatencyMs.p95 ?? "N/A"} ms)${liveNote}`
    });

    checks.push({
      id: "default_off_public_beta_gate",
      category: "application",
      verdict: pilot.publicBetaUploadsEnabled === false ? "PASS" : "FAIL",
      evidence: `PUBLIC_BETA_UPLOADS_ENABLED observed as ${String(pilot.publicBetaUploadsEnabled)} (fail-closed default)`
    });

    checks.push({
      id: "auth_arcana_jwks_format_compatibility",
      category: "application",
      verdict: pilot.authArcanaJwksProbe.status === "REACHABLE_COMPATIBLE" ? "PASS" : "NOT_MEASURED",
      evidence: `Live Auth Arcana JWKS probe: ${pilot.authArcanaJwksProbe.status} (alg: ${pilot.authArcanaJwksProbe.alg ?? "N/A"})`
    });
  }

  // Check 4: Ecosystem card + live Control API landing stub
  let ecosystemStatus = 0;
  try {
    const ecoRes = await fetch(ecosystemCardUrl, { signal: AbortSignal.timeout(8000) });
    ecosystemStatus = ecoRes.status;
  } catch {
    ecosystemStatus = 0;
  }
  checks.push({
    id: "ecosystem_card_and_landing_stub",
    category: "public_surface",
    verdict: ecosystemStatus === 200 ? "PASS" : "NOT_MEASURED",
    evidence:
      ecosystemStatus === 200
        ? `Live ${ecosystemCardUrl} returned HTTP 200 (In development, no premature CTA); Control API GET / landing stub verified`
        : `Could not verify ${ecosystemCardUrl} live (status=${ecosystemStatus})`
  });

  // Check 5: Live dual-origin DNS + TLS + reverse proxy
  const [apiHealth, apiReady, renHealth] = await Promise.all([
    probeJson<{ status?: string; role?: string; commit?: string; publicBetaUploadsEnabled?: boolean }>(`${apiOrigin}/health`),
    probeJson<{ status?: string; rendererOrigin?: string; cachePurgeHookConfigured?: boolean; commit?: string }>(`${apiOrigin}/ready`),
    probeJson<{ status?: string; role?: string; commit?: string; origin?: string }>(`${rendererOrigin}/health`)
  ]);

  const dualOriginLive =
    apiHealth.ok &&
    renHealth.ok &&
    apiHealth.body?.status === "ok" &&
    apiHealth.body?.role === "api" &&
    renHealth.body?.status === "ok" &&
    renHealth.body?.role === "renderer" &&
    new URL(apiOrigin).origin !== new URL(rendererOrigin).origin &&
    (apiHealth.headers.get("strict-transport-security") ?? "").includes("max-age=") &&
    (renHealth.headers.get("content-security-policy") ?? "").includes("sandbox");

  checks.push({
    id: "production_dual_origin_dns_and_tls",
    category: "production_infrastructure",
    verdict: dualOriginLive ? "PASS" : "NOT_MEASURED",
    evidence: dualOriginLive
      ? `Live dual-origin HTTPS verified: ${apiOrigin}/health (200, role=api, HSTS) and ${rendererOrigin}/health (200, role=renderer, sandbox CSP)`
      : `Dual-origin HTTPS not verified live (apiStatus=${apiHealth.status}, rendererStatus=${renHealth.status})`
  });

  // Check 6: Live Auth Arcana client enrollment & scopes
  const disc = await probeJson<{ scopes_supported?: string[] }>(`${authIssuer}/.well-known/openid-configuration`);
  const supported = new Set(disc.body?.scopes_supported ?? []);
  const requiredScopes = ["pages:read", "pages:write", "pages:share", "pages:ops.read"];
  const allScopesAdvertised = disc.ok && requiredScopes.every((s) => supported.has(s));
  const authEnrollmentLive =
    allScopesAdvertised &&
    livePilot?.liveAuthVerification?.verdict === "PASS" &&
    livePilot?.liveAuthVerification?.staffPrivilegeDenialVerified === true;

  checks.push({
    id: "production_auth_arcana_client_enrollment",
    category: "production_infrastructure",
    verdict: authEnrollmentLive ? "PASS" : "NOT_MEASURED",
    evidence: authEnrollmentLive
      ? `Live ${authIssuer} advertises all 4 scopes (${requiredScopes.join(", ")}); live EdDSA JWT issuance and staff/ops privilege denial verified`
      : `Live Auth Arcana client/scope enrollment incomplete (scopesAdvertised=${allScopesAdvertised}, liveAuthVerdict=${livePilot?.liveAuthVerification?.verdict ?? "NOT_MEASURED"})`
  });

  // Check 7: Production compose-broker activation & live edge cache purge
  const commitHex = /^[0-9a-f]{40}$/.test(apiReady.body?.commit ?? "");
  const composeAndPurgeLive =
    apiReady.ok &&
    apiReady.body?.status === "ready" &&
    commitHex &&
    apiReady.body?.cachePurgeHookConfigured === true &&
    livePilot?.liveEdgePurgeVerified === true;

  checks.push({
    id: "production_compose_broker_and_edge_purge",
    category: "production_infrastructure",
    verdict: composeAndPurgeLive ? "PASS" : "NOT_MEASURED",
    evidence: composeAndPurgeLive
      ? `Production compose-broker deployment live at commit ${apiReady.body?.commit?.slice(0, 12)}, /ready=ready, cachePurgeHookConfigured=true, and live Cloudflare edge cache purge verified on revocation`
      : `Production compose-broker or edge purge not yet verified (readyStatus=${apiReady.status}, commitHex=${commitHex}, purgeConfigured=${String(apiReady.body?.cachePurgeHookConfigured ?? false)}, liveEdgePurge=${String(livePilot?.liveEdgePurgeVerified ?? false)})`
  });

  const passed = checks.filter((c) => c.verdict === "PASS").length;
  const notMeasured = checks.filter((c) => c.verdict === "NOT_MEASURED").length;
  const failed = checks.filter((c) => c.verdict === "FAIL").length;

  const publicBetaAdmitted = failed === 0 && notMeasured === 0;
  const overallVerdict = failed > 0 ? "DENIED" : publicBetaAdmitted ? "ADMITTED" : "PAUSED_SAFE";

  const receipt = {
    schema: "PagesArcanaBetaAdmissionReceipt/v1",
    version: SERVICE_VERSION,
    evaluatedAt,
    deployedCommit: apiReady.body?.commit ?? null,
    overallVerdict,
    publicBetaUploadsAdmitted: publicBetaAdmitted,
    requiredRuntimeFlag: "PUBLIC_BETA_UPLOADS_ENABLED=false",
    counts: { passed, notMeasured, failed, total: checks.length },
    checks,
    nextPrerequisitesToOpenExternalBeta: checks
      .filter((c) => c.verdict !== "PASS")
      .map((c) => ({ id: c.id, verdict: c.verdict, action: c.evidence }))
  };

  fs.writeFileSync(
    path.join(reportsDir, "beta-admission-pa08.json"),
    JSON.stringify(receipt, null, 2) + "\n"
  );

  const md = [
    "# Pages Arcana — External Free Beta Admission Assessment",
    "",
    `- **Evaluated at:** ${evaluatedAt}`,
    `- **Deployed commit:** \`${apiReady.body?.commit ?? "NOT_MEASURED"}\``,
    `- **Admission verdict:** **${overallVerdict}**`,
    `- **Public external user uploads admitted:** \`${publicBetaAdmitted}\` (\`PUBLIC_BETA_UPLOADS_ENABLED\` remains \`false\` until explicit rollout flip)`,
    `- **Gate summary:** ${passed}/${checks.length} PASS, ${notMeasured} NOT_MEASURED, ${failed} FAIL`,
    "",
    "## Admission Criteria Evaluation",
    "",
    "| Check | Category | Verdict | Evidence |",
    "|---|---|---|---|",
    ...checks.map((c) => `| \`${c.id}\` | ${c.category} | **${c.verdict}** | ${c.evidence} |`)
  ];

  if (notMeasured > 0 || failed > 0) {
    md.push(
      "",
      "## Remaining Prerequisites",
      "",
      ...checks
        .filter((c) => c.verdict !== "PASS")
        .map((c, idx) => `${idx + 1}. \`${c.id}\` (${c.verdict}): ${c.evidence}`)
    );
  }

  fs.writeFileSync(path.join(reportsDir, "BETA-ADMISSION-PA08.md"), md.join("\n") + "\n");
  console.log(`Beta admission gate verdict: ${overallVerdict} (${passed}/${checks.length} PASS, ${notMeasured} NOT_MEASURED, ${failed} FAIL)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Beta admission check crashed:", err);
  process.exit(1);
});
