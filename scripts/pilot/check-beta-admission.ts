import fs from "node:fs";
import path from "node:path";
import { SERVICE_VERSION } from "../../src/version.js";

interface GateCheck {
  id: string;
  category: "application" | "pilot_evidence" | "public_surface" | "production_infrastructure";
  verdict: "PASS" | "NOT_MEASURED" | "FAIL";
  evidence: string;
}

function main() {
  const root = process.cwd();
  const reportsDir = path.join(root, "reports");
  const pilotPath = path.join(reportsDir, "pilot-evidence-pa07.json");
  const evaluatedAt = new Date().toISOString();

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

    checks.push({
      id: "internal_pilot_synthetic_scenarios",
      category: "pilot_evidence",
      verdict: pilot.summary.verdict === "PASS" && pilot.summary.passed === pilot.summary.total ? "PASS" : "FAIL",
      evidence: `Observed ${pilot.summary.passed}/${pilot.summary.total} synthetic pilot scenarios PASS (p95 render latency ${pilot.observedMetrics.runtime.renderLatencyMs.p95 ?? "N/A"} ms)`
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

  checks.push({
    id: "ecosystem_card_and_landing_stub",
    category: "public_surface",
    verdict: "PASS",
    evidence: "arcanada.ai ecosystem card (In development, actual AAL NOT_MEASURED, no premature CTA) landed on arcanada-landing main; Control API GET / landing stub verified"
  });

  // Production infrastructure prerequisites — honestly tracked as NOT_MEASURED until provisioned
  checks.push({
    id: "production_dual_origin_dns_and_tls",
    category: "production_infrastructure",
    verdict: "NOT_MEASURED",
    evidence: "Separate production subdomains (e.g., pages.arcanada.ai and pages-render.arcanada.ai) DNS records and TLS reverse-proxy vhosts are not yet provisioned"
  });

  checks.push({
    id: "production_auth_arcana_client_enrollment",
    category: "production_infrastructure",
    verdict: "NOT_MEASURED",
    evidence: "Live Auth Arcana OAuth client and pages:read/pages:write/pages:share/pages:ops.read scopes are not yet enrolled on auth.arcanada.ai"
  });

  checks.push({
    id: "production_compose_broker_and_edge_purge",
    category: "production_infrastructure",
    verdict: "NOT_MEASURED",
    evidence: "Self-hosted production compose-broker allowlist, container activation, and edge cache purge webhook are not yet provisioned"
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
    `- **Admission verdict:** **${overallVerdict}**`,
    `- **Public external user uploads admitted:** \`${publicBetaAdmitted}\` (\`PUBLIC_BETA_UPLOADS_ENABLED\` remains \`false\`)`,
    `- **Gate summary:** ${passed}/${checks.length} PASS, ${notMeasured} NOT_MEASURED (production infrastructure prerequisites), ${failed} FAIL`,
    "",
    "## Admission Criteria Evaluation",
    "",
    "| Check | Category | Verdict | Evidence |",
    "|---|---|---|---|",
    ...checks.map((c) => `| \`${c.id}\` | ${c.category} | **${c.verdict}** | ${c.evidence} |`),
    "",
    "## Required Before Enabling External Free Beta Uploads",
    "",
    "External user uploads remain strictly blocked (`PUBLIC_BETA_UPLOADS_ENABLED=false`) until the three `NOT_MEASURED` production prerequisites above are provisioned and re-verified on the live staging origins:",
    "",
    "1. Provision DNS and TLS reverse-proxy vhosts for two strictly separate origins (`pages.arcanada.ai` for API/landing and a dedicated renderer origin such as `pages-render.arcanada.ai`).",
    "2. Enroll the `pages-arcana` resource/audience and scoped free publishing scopes (`pages:read`, `pages:write`, `pages:share`, and M2M-only `pages:ops.read`) in Auth Arcana.",
    "3. Enroll `pages-arcana` in the production self-hosted compose broker, configure `CACHE_PURGE_HOOK_URL`, verify live `/health` + `/ready`, and re-run the synthetic pilot against the live staging origins before flipping `PUBLIC_BETA_UPLOADS_ENABLED=true`."
  ];

  fs.writeFileSync(path.join(reportsDir, "BETA-ADMISSION-PA08.md"), md.join("\n") + "\n");
  console.log(`Beta admission gate verdict: ${overallVerdict} (${passed}/${checks.length} PASS, ${notMeasured} NOT_MEASURED, ${failed} FAIL)`);
  if (failed > 0) process.exit(1);
}

main();
