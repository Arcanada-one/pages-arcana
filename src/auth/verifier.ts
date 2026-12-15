import { createHash } from "node:crypto";
import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTVerifyGetKey
} from "jose";
import {
  AuthError,
  OPS_SCOPES,
  USER_PUBLISHING_SCOPES,
  type AuthenticatedPrincipal,
  type PagesScope
} from "./types.js";

const ALLOWED_JWT_ALGS = ["EdDSA", "RS256"] as const;
const USER_SCOPE_SET = new Set<string>(USER_PUBLISHING_SCOPES);
const OPS_SCOPE_SET = new Set<string>(OPS_SCOPES);

export interface IntrospectionResponse {
  active: boolean;
  sub?: string;
  scope?: string;
  client_id?: string;
  token_use?: string;
  exp?: number;
  iat?: number;
  aud?: string | string[];
}

export interface AuthVerifierOptions {
  issuer: string;
  jwksUri: string;
  audience: string;
  introspectionUrl?: string;
  introspectionClientId?: string;
  introspectionClientSecret?: string;
  /** Optional local JWKSet for offline unit tests and synthetic internal pilot. */
  localJwks?: JSONWebKeySet;
  /** Optional custom fetch for introspection testing. */
  fetchFn?: typeof fetch;
  /** Introspection call timeout (PA-SEC-07). Default 3000 ms. */
  introspectionTimeoutMs?: number;
  /** How long a refused opaque token is answered from memory. Default 30 s; unreachable/timeout 5 s. */
  introspectionNegativeTtlMs?: number;
  now?: () => number;
}

const NEGATIVE_CACHE_MAX = 10_000;
const TRANSIENT_NEGATIVE_TTL_MS = 5_000;

function parseScopes(raw: unknown): string[] {
  if (typeof raw === "string") {
    return raw
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === "string").map((s) => s.trim());
  }
  return [];
}

function extractBearerToken(authHeader: string | undefined): string {
  if (!authHeader) {
    throw new AuthError(401, "AUTH_MISSING", "Authorization Bearer token is required");
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) {
    throw new AuthError(401, "AUTH_MALFORMED", "Authorization header must use Bearer scheme");
  }
  return match[1];
}

export class AuthArcanaVerifier {
  private readonly keyResolver: JWTVerifyGetKey;
  private readonly issuer: string;
  private readonly audience: string;
  private readonly introspectionUrl: string;
  private readonly introspectionClientId: string;
  private readonly introspectionClientSecret: string;
  private readonly fetchFn: typeof fetch;
  private readonly introspectionTimeoutMs: number;
  private readonly negativeTtlMs: number;
  private readonly now: () => number;
  /** sha256(token) -> refusal and its expiry; a guessed token costs one outbound call per TTL, not one per request. */
  private readonly negativeCache = new Map<string, { error: AuthError; until: number }>();
  introspectionCalls = 0;

  constructor(options: AuthVerifierOptions) {
    this.issuer = options.issuer;
    this.audience = options.audience;
    this.introspectionUrl = options.introspectionUrl ?? "";
    this.introspectionClientId = options.introspectionClientId ?? "";
    this.introspectionClientSecret = options.introspectionClientSecret ?? "";
    this.fetchFn = options.fetchFn ?? fetch;
    this.introspectionTimeoutMs = options.introspectionTimeoutMs ?? 3000;
    this.negativeTtlMs = options.introspectionNegativeTtlMs ?? 30_000;
    this.now = options.now ?? Date.now;

    if (options.localJwks) {
      this.keyResolver = createLocalJWKSet(options.localJwks);
    } else {
      this.keyResolver = createRemoteJWKSet(new URL(options.jwksUri));
    }
  }

  async verifyAuthorizationHeader(authHeader: string | undefined): Promise<AuthenticatedPrincipal> {
    const token = extractBearerToken(authHeader);
    if (token.startsWith("arc_pat_") || token.startsWith("arc_api_")) {
      return this.verifyOpaqueToken(token);
    }
    return this.verifyJwt(token);
  }

  private async verifyJwt(token: string): Promise<AuthenticatedPrincipal> {
    // Reject obvious non-JWT or alg:none early
    if (token.split(".").length !== 3) {
      throw new AuthError(401, "AUTH_INVALID_TOKEN", "Token is not a valid JWT or supported Auth Arcana key");
    }

    try {
      const { payload } = await jwtVerify(token, this.keyResolver, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: [...ALLOWED_JWT_ALGS]
      });

      const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
      if (!sub) {
        throw new AuthError(401, "AUTH_MISSING_SUB", "Verified token is missing a subject identifier");
      }

      const rawScopes = parseScopes(payload.scope ?? payload.scp);
      const tokenUse = typeof payload.token_use === "string" ? payload.token_use : "";
      const grantType = typeof payload.gty === "string" ? payload.gty : "";
      const clientId =
        typeof payload.azp === "string"
          ? payload.azp
          : typeof payload.client_id === "string"
            ? payload.client_id
            : null;
      // Auth Arcana M2M client_credentials JWTs identify the service principal with sub === client_id.
      const isClientPrincipal = Boolean(clientId && sub === clientId);
      const isM2mOps =
        tokenUse === "m2m" || grantType === "client_credentials" || isClientPrincipal;

      // Enforce strict scope allowlist: ignore any staff/admin/wildcard claims completely.
      const filteredScopes = new Set<PagesScope>();
      for (const s of rawScopes) {
        if (USER_SCOPE_SET.has(s)) {
          filteredScopes.add(s as PagesScope);
        } else if (isM2mOps && OPS_SCOPE_SET.has(s)) {
          filteredScopes.add(s as PagesScope);
        }
      }

      if (filteredScopes.size === 0) {
        throw new AuthError(
          403,
          "AUTH_NO_PAGES_SCOPE",
          "Token carries no authorized Pages Arcana scopes"
        );
      }

      const delegatedAgent =
        Boolean(payload.act) ||
        Boolean(payload.delegated_agent) ||
        (clientId !== null && !isM2mOps);

      const onlyOps =
        isM2mOps &&
        filteredScopes.has("pages:ops.read") &&
        !filteredScopes.has("pages:write") &&
        !filteredScopes.has("pages:share");

      return {
        sub,
        tokenType: "jwt",
        clientId,
        delegatedAgent,
        scopes: filteredScopes,
        entitlementTier: onlyOps ? "ops_m2m" : "free_pilot",
        staffPrivilegesGranted: false,
        issuedAt: typeof payload.iat === "number" ? payload.iat : Math.floor(Date.now() / 1000),
        expiresAt: typeof payload.exp === "number" ? payload.exp : Math.floor(Date.now() / 1000)
      };
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError(401, "AUTH_VERIFICATION_FAILED", "Auth Arcana token verification failed");
    }
  }

  private async verifyOpaqueToken(token: string): Promise<AuthenticatedPrincipal> {
    if (!this.introspectionUrl) {
      throw new AuthError(
        401,
        "AUTH_INTROSPECTION_UNAVAILABLE",
        "Opaque Auth Arcana token introspection is not configured (fail-closed)"
      );
    }
    const key = createHash("sha256").update(token).digest("hex");
    const cached = this.negativeCache.get(key);
    if (cached) {
      if (cached.until > this.now()) throw cached.error;
      this.negativeCache.delete(key);
    }
    try {
      return await this.introspect(token);
    } catch (err) {
      if (err instanceof AuthError) {
        const transient = err.code === "AUTH_INTROSPECTION_ERROR";
        if (this.negativeCache.size >= NEGATIVE_CACHE_MAX) {
          const oldest = this.negativeCache.keys().next().value;
          if (oldest !== undefined) this.negativeCache.delete(oldest);
        }
        this.negativeCache.set(key, {
          error: err,
          until: this.now() + (transient ? TRANSIENT_NEGATIVE_TTL_MS : this.negativeTtlMs)
        });
      }
      throw err;
    }
  }

  private async introspect(token: string): Promise<AuthenticatedPrincipal> {
    if (!this.introspectionUrl) {
      throw new AuthError(
        401,
        "AUTH_INTROSPECTION_UNAVAILABLE",
        "Opaque Auth Arcana token introspection is not configured (fail-closed)"
      );
    }

    const tokenType = token.startsWith("arc_pat_") ? "pat" : "api_key";

    let resp: Response;
    try {
      const headers: Record<string, string> = {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json"
      };
      if (this.introspectionClientId && this.introspectionClientSecret) {
        const basic = Buffer.from(
          `${this.introspectionClientId}:${this.introspectionClientSecret}`
        ).toString("base64");
        headers.authorization = `Basic ${basic}`;
      }
      this.introspectionCalls++;
      resp = await this.fetchFn(this.introspectionUrl, {
        method: "POST",
        headers,
        body: new URLSearchParams({ token }).toString(),
        signal: AbortSignal.timeout(this.introspectionTimeoutMs)
      });
    } catch {
      throw new AuthError(401, "AUTH_INTROSPECTION_ERROR", "Auth Arcana introspection unreachable (fail-closed)");
    }

    if (!resp.ok) {
      throw new AuthError(401, "AUTH_INTROSPECTION_DENIED", "Auth Arcana introspection rejected request");
    }

    let data: IntrospectionResponse;
    try {
      data = (await resp.json()) as IntrospectionResponse;
    } catch {
      throw new AuthError(401, "AUTH_INTROSPECTION_MALFORMED", "Auth Arcana introspection returned invalid JSON");
    }

    if (!data.active || !data.sub) {
      throw new AuthError(401, "AUTH_TOKEN_INACTIVE", "Auth Arcana token is inactive or revoked");
    }

    if (data.aud) {
      const auds = Array.isArray(data.aud) ? data.aud : [data.aud];
      if (!auds.includes(this.audience)) {
        throw new AuthError(401, "AUTH_AUDIENCE_MISMATCH", "Introspected token audience does not match pages-arcana");
      }
    }

    const rawScopes = parseScopes(data.scope);
    const isM2mOps = data.token_use === "m2m";
    const filteredScopes = new Set<PagesScope>();
    for (const s of rawScopes) {
      if (USER_SCOPE_SET.has(s)) {
        filteredScopes.add(s as PagesScope);
      } else if (isM2mOps && OPS_SCOPE_SET.has(s)) {
        filteredScopes.add(s as PagesScope);
      }
    }

    if (filteredScopes.size === 0) {
      throw new AuthError(403, "AUTH_NO_PAGES_SCOPE", "Token carries no authorized Pages Arcana scopes");
    }

    return {
      sub: data.sub,
      tokenType,
      clientId: data.client_id ?? null,
      delegatedAgent: tokenType === "api_key" || Boolean(data.client_id),
      scopes: filteredScopes,
      entitlementTier:
        isM2mOps && filteredScopes.has("pages:ops.read") && !filteredScopes.has("pages:write")
          ? "ops_m2m"
          : "free_pilot",
      staffPrivilegesGranted: false,
      issuedAt: data.iat ?? Math.floor(Date.now() / 1000),
      expiresAt: data.exp ?? Math.floor(Date.now() / 1000) + 300
    };
  }
}
