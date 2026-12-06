import type { AppConfig } from "../config.js";
import {
  AuthError,
  type AuthenticatedPrincipal,
  type PagesScope,
  type PublishingEntitlement
} from "./types.js";

export class EntitlementResolver {
  private readonly pilotSubjects: ReadonlySet<string>;

  constructor(private readonly config: AppConfig) {
    this.pilotSubjects = new Set(config.pilotAllowedSubjects);
  }

  resolve(principal: AuthenticatedPrincipal): PublishingEntitlement {
    const admitted = this.isUploadAdmitted(principal);

    return {
      sub: principal.sub,
      tier: "free_pilot",
      staffPrivilegesGranted: false,
      delegatedAgent: principal.delegatedAgent,
      clientId: principal.clientId,
      scopes: [...principal.scopes],
      uploadsAdmitted: admitted.allowed,
      admissionReason: admitted.reason,
      limits: {
        maxHtmlBytes: this.config.maxHtmlBytes,
        maxCssBytes: this.config.maxCssBytes,
        maxAssetsPerPage: this.config.maxAssetsPerPage,
        maxAssetsTotalBytes: this.config.maxAssetsTotalBytes,
        maxActivePagesPerAccount: this.config.maxActivePagesPerAccount,
        defaultTtlDays: this.config.defaultTtlDays,
        maxTtlDays: this.config.maxTtlDays,
        note: "Pilot default limits to validate; not measured production capacity"
      }
    };
  }

  requireScope(principal: AuthenticatedPrincipal, scope: PagesScope): void {
    if (!principal.scopes.has(scope)) {
      throw new AuthError(
        403,
        "AUTH_INSUFFICIENT_SCOPE",
        `Missing required scope '${scope}'`
      );
    }
  }

  requireUploadAdmission(principal: AuthenticatedPrincipal): void {
    this.requireScope(principal, "pages:write");
    const verdict = this.isUploadAdmitted(principal);
    if (!verdict.allowed) {
      throw new AuthError(403, "EXTERNAL_BETA_NOT_OPEN", verdict.reason);
    }
  }

  requireOpsMetrics(principal: AuthenticatedPrincipal): void {
    if (principal.entitlementTier !== "ops_m2m" || !principal.scopes.has("pages:ops.read")) {
      throw new AuthError(
        403,
        "AUTH_OPS_SCOPE_REQUIRED",
        "Ordinary user accounts do not have staff or operator metrics privileges"
      );
    }
  }

  private isUploadAdmitted(principal: AuthenticatedPrincipal): { allowed: boolean; reason: string } {
    if (this.config.publicBetaUploadsEnabled) {
      return {
        allowed: true,
        reason: "External free beta admission enabled"
      };
    }
    if (this.pilotSubjects.has(principal.sub)) {
      return {
        allowed: true,
        reason: "Admitted to internal pilot allowlist"
      };
    }
    return {
      allowed: false,
      reason:
        "External public user uploads are disabled until internal pilot evidence and beta admission are complete"
    };
  }
}
