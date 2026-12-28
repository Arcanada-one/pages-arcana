import type { AppConfig } from "../config.js";
import {
  AuthError,
  type AuthenticatedPrincipal,
  type PagesScope,
  type PublishingEntitlement
} from "./types.js";

export class EntitlementResolver {
  private readonly pilotSubjects: ReadonlySet<string>;
  private readonly permanentRetentionSubjects: ReadonlySet<string>;
  private readonly paidPermanentStorageSubjects: ReadonlySet<string>;
  private readonly paidCustomFooterSubjects: ReadonlySet<string>;
  private readonly paidExtendedLimitsSubjects: ReadonlySet<string>;

  constructor(private readonly config: AppConfig) {
    this.pilotSubjects = new Set(config.pilotAllowedSubjects);
    this.permanentRetentionSubjects = new Set([
      ...config.pilotAllowedSubjects,
      ...config.permanentRetentionSubjects
    ]);
    this.paidPermanentStorageSubjects = new Set(config.paidPermanentStorageSubjects);
    this.paidCustomFooterSubjects = new Set(config.paidCustomFooterSubjects);
    this.paidExtendedLimitsSubjects = new Set(config.paidExtendedLimitsSubjects);
  }

  isArcanadaInternal(sub: string): boolean {
    return this.permanentRetentionSubjects.has(sub);
  }

  hasPermanentStorage(sub: string): boolean {
    return this.isArcanadaInternal(sub) || this.paidPermanentStorageSubjects.has(sub);
  }

  hasCustomFooter(sub: string): boolean {
    return this.paidCustomFooterSubjects.has(sub);
  }

  hasExtendedLimits(sub: string): boolean {
    return (
      this.isArcanadaInternal(sub) ||
      this.paidExtendedLimitsSubjects.has(sub) ||
      this.paidPermanentStorageSubjects.has(sub) ||
      this.paidCustomFooterSubjects.has(sub)
    );
  }

  effectiveMaxHtmlBytes(sub: string): number {
    return this.hasExtendedLimits(sub)
      ? Math.max(this.config.maxHtmlBytes, this.config.maxHtmlBytesExtended)
      : this.config.maxHtmlBytes;
  }

  effectiveMaxActivePages(sub: string): number {
    return this.hasExtendedLimits(sub)
      ? Math.max(this.config.maxActivePagesPerAccount, this.config.maxActivePagesExtended)
      : this.config.maxActivePagesPerAccount;
  }

  requirePermanentStorage(principal: AuthenticatedPrincipal): void {
    if (!this.hasPermanentStorage(principal.sub)) {
      throw new AuthError(
        403,
        "ENTITLEMENT_PERMANENT_STORAGE_REQUIRED",
        "Permanent page storage requires a paid permanent-storage plan or an Arcanada internal account"
      );
    }
  }

  requireCustomFooter(principal: AuthenticatedPrincipal): void {
    if (!this.hasCustomFooter(principal.sub)) {
      throw new AuthError(
        403,
        "ENTITLEMENT_CUSTOM_FOOTER_REQUIRED",
        "Custom footer requires a paid custom-footer plan"
      );
    }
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
      features: {
        permanentStorage: this.hasPermanentStorage(principal.sub),
        permanentStorageDefault: this.isArcanadaInternal(principal.sub),
        customFooter: this.hasCustomFooter(principal.sub)
      },
      limits: {
        maxHtmlBytes: this.effectiveMaxHtmlBytes(principal.sub),
        maxCssBytes: this.config.maxCssBytes,
        maxAssetsPerPage: this.config.maxAssetsPerPage,
        maxAssetsTotalBytes: this.config.maxAssetsTotalBytes,
        maxActivePagesPerAccount: this.effectiveMaxActivePages(principal.sub),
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
