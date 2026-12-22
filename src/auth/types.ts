export const USER_PUBLISHING_SCOPES = [
  "pages:read",
  "pages:write",
  "pages:share"
] as const;

export const OPS_SCOPES = ["pages:ops.read"] as const;

export const ALL_ALLOWED_SCOPES = [
  ...USER_PUBLISHING_SCOPES,
  ...OPS_SCOPES
] as const;

export type UserPublishingScope = (typeof USER_PUBLISHING_SCOPES)[number];
export type OpsScope = (typeof OPS_SCOPES)[number];
export type PagesScope = (typeof ALL_ALLOWED_SCOPES)[number];

export interface AuthenticatedPrincipal {
  /** Auth Arcana subject UUID (sole user identity; no local user table). */
  readonly sub: string;
  readonly tokenType: "jwt" | "pat" | "api_key";
  readonly clientId: string | null;
  readonly delegatedAgent: boolean;
  readonly scopes: ReadonlySet<PagesScope>;
  readonly entitlementTier: "free_pilot" | "ops_m2m";
  /** Hard invariant: ordinary publishing accounts never receive staff privileges. */
  readonly staffPrivilegesGranted: false;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface PublishingEntitlement {
  readonly sub: string;
  readonly tier: "free_pilot";
  readonly staffPrivilegesGranted: false;
  readonly delegatedAgent: boolean;
  readonly clientId: string | null;
  readonly scopes: PagesScope[];
  readonly uploadsAdmitted: boolean;
  readonly admissionReason: string;
  readonly features: {
    readonly permanentStorage: boolean;
    readonly permanentStorageDefault: boolean;
    readonly customFooter: boolean;
  };
  readonly limits: {
    readonly maxHtmlBytes: number;
    readonly maxCssBytes: number;
    readonly maxAssetsPerPage: number;
    readonly maxAssetsTotalBytes: number;
    readonly maxActivePagesPerAccount: number;
    readonly defaultTtlDays: number;
    readonly maxTtlDays: number;
    readonly note: string;
  };
}

export class AuthError extends Error {
  constructor(
    public readonly statusCode: 401 | 403,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AuthError";
  }
}
