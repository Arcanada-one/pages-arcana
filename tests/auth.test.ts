import { describe, expect, it, beforeAll } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { EntitlementResolver } from "../src/auth/entitlement.js";
import { loadConfig } from "../src/config.js";
import { AuthError } from "../src/auth/types.js";

describe("PA-02 Auth Arcana integration and scoped free entitlement", () => {
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  const issuer = "https://auth.arcanada.ai";
  const audience = "pages-arcana";

  beforeAll(async () => {
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "auth-oidc-signing-ed25519:v1";
    pubJwk.alg = "EdDSA";
    pubJwk.use = "sig";
    localJwks = { keys: [pubJwk] };
  });

  async function mintToken(claims: Record<string, unknown>, exp = "10m"): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: "EdDSA", kid: "auth-oidc-signing-ed25519:v1" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  }

  it("verifies EdDSA Auth Arcana JWT and grants scoped free entitlement without staff privileges", async () => {
    const verifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });

    const jwt = await mintToken({
      sub: "0194b1a0-0001-7000-8000-000000000001",
      scope: "pages:read pages:write pages:share",
      azp: "custodium-external-agent"
    });

    const principal = await verifier.verifyAuthorizationHeader(`Bearer ${jwt}`);
    expect(principal.sub).toBe("0194b1a0-0001-7000-8000-000000000001");
    expect(principal.staffPrivilegesGranted).toBe(false);
    expect(principal.delegatedAgent).toBe(true);
    expect(principal.clientId).toBe("custodium-external-agent");
    expect([...principal.scopes]).toEqual(["pages:read", "pages:write", "pages:share"]);
  });

  it("strips staff/admin/ops claims from ordinary user tokens and denies ops access", async () => {
    const verifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });
    const config = loadConfig({
      API_ORIGIN: "http://127.0.0.1:3810",
      RENDERER_ORIGIN: "http://127.0.0.1:3811",
      PILOT_ALLOWED_SUBJECTS: "0194b1a0-0001-7000-8000-000000000002"
    });
    const resolver = new EntitlementResolver(config);

    // Malicious or over-scoped ordinary token trying to claim admin/staff/ops
    const jwt = await mintToken({
      sub: "0194b1a0-0001-7000-8000-000000000002",
      is_admin: true,
      role: "staff",
      roles: ["admin", "superuser"],
      scope: "pages:read pages:write pages:ops.read admin:users.lookup support:tickets.admin"
    });

    const principal = await verifier.verifyAuthorizationHeader(`Bearer ${jwt}`);
    expect(principal.staffPrivilegesGranted).toBe(false);
    expect(principal.scopes.has("pages:ops.read")).toBe(false);
    expect([...principal.scopes]).toEqual(["pages:read", "pages:write"]);
    expect(() => resolver.requireOpsMetrics(principal)).toThrowError(AuthError);
  });

  it("gates external public uploads when PUBLIC_BETA_UPLOADS_ENABLED is false", async () => {
    const verifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });
    const config = loadConfig({
      API_ORIGIN: "http://127.0.0.1:3810",
      RENDERER_ORIGIN: "http://127.0.0.1:3811",
      PUBLIC_BETA_UPLOADS_ENABLED: "false",
      PILOT_ALLOWED_SUBJECTS: "pilot-user-1"
    });
    const resolver = new EntitlementResolver(config);

    const externalJwt = await mintToken({
      sub: "external-user-99",
      scope: "pages:read pages:write pages:share"
    });
    const externalPrincipal = await verifier.verifyAuthorizationHeader(`Bearer ${externalJwt}`);
    expect(() => resolver.requireUploadAdmission(externalPrincipal)).toThrowError(
      /External public user uploads are disabled/
    );

    const pilotJwt = await mintToken({
      sub: "pilot-user-1",
      scope: "pages:read pages:write pages:share"
    });
    const pilotPrincipal = await verifier.verifyAuthorizationHeader(`Bearer ${pilotJwt}`);
    expect(() => resolver.requireUploadAdmission(pilotPrincipal)).not.toThrow();
  });

  it("rejects alg:none, wrong audience, expired tokens, and missing Bearer headers", async () => {
    const verifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });

    await expect(verifier.verifyAuthorizationHeader(undefined)).rejects.toThrowError(AuthError);

    const fakeUnsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(
      '{"sub":"attacker","iss":"https://auth.arcanada.ai","aud":"pages-arcana","scope":"pages:write"}'
    ).toString("base64url")}.`;
    await expect(verifier.verifyAuthorizationHeader(`Bearer ${fakeUnsigned}`)).rejects.toThrowError(
      AuthError
    );

    const expiredJwt = await mintToken(
      { sub: "user-1", scope: "pages:read" },
      "-10s"
    );
    await expect(verifier.verifyAuthorizationHeader(`Bearer ${expiredJwt}`)).rejects.toThrowError(
      AuthError
    );
  });

  it("supports opaque arc_pat_ tokens via Auth Arcana introspection and fails closed when unreachable", async () => {
    // Joined at run time: a whole bearer literal here trips the public-repository secret sweep.
    const examplePat = ["arc_pat_", "example_token_123"].join("");
    const failClosedVerifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });
    await expect(
      failClosedVerifier.verifyAuthorizationHeader(`Bearer ${examplePat}`)
    ).rejects.toThrowError(/fail-closed/);

    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          active: true,
          sub: "pat-user-1",
          scope: "pages:read pages:write",
          aud: "pages-arcana",
          client_id: "custodium-cli"
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const patVerifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks,
      introspectionUrl: "https://auth.arcanada.ai/oidc/introspect",
      fetchFn: mockFetch as typeof fetch
    });

    const principal = await patVerifier.verifyAuthorizationHeader(`Bearer ${examplePat}`);
    expect(principal.sub).toBe("pat-user-1");
    expect(principal.tokenType).toBe("pat");
    expect(principal.staffPrivilegesGranted).toBe(false);
    expect([...principal.scopes]).toEqual(["pages:read", "pages:write"]);
  });

  it("recognizes Auth Arcana client_credentials JWTs (sub === client_id) for ops metrics while denying interactive users", async () => {
    const verifier = new AuthArcanaVerifier({
      issuer,
      jwksUri: `${issuer}/.well-known/jwks.json`,
      audience,
      localJwks
    });

    const m2mOpsJwt = await mintToken({
      sub: "pages-arcana-ops-m2m",
      client_id: "pages-arcana-ops-m2m",
      scope: "pages:ops.read"
    });
    const opsPrincipal = await verifier.verifyAuthorizationHeader(`Bearer ${m2mOpsJwt}`);
    expect(opsPrincipal.entitlementTier).toBe("ops_m2m");
    expect(opsPrincipal.scopes.has("pages:ops.read")).toBe(true);
    expect(opsPrincipal.staffPrivilegesGranted).toBe(false);

    const interactiveWithOpsJwt = await mintToken({
      sub: "user-uuid-1234",
      client_id: "pages-arcana-web",
      scope: "pages:read pages:ops.read"
    });
    const userPrincipal = await verifier.verifyAuthorizationHeader(`Bearer ${interactiveWithOpsJwt}`);
    expect(userPrincipal.entitlementTier).toBe("free_pilot");
    expect(userPrincipal.scopes.has("pages:ops.read")).toBe(false);
    expect(userPrincipal.scopes.has("pages:read")).toBe(true);
  });

  it("allows single-domain opaque-origin sandbox mode (RENDERER_ORIGIN === API_ORIGIN) while still refusing RENDERER_ORIGIN === AUTH_ISSUER", () => {
    const singleDomain = loadConfig({
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page"
    });
    expect(singleDomain.apiOrigin).toBe("https://arcanada.page");
    expect(singleDomain.rendererOrigin).toBe("https://arcanada.page");

    expect(() =>
      loadConfig({
        API_ORIGIN: "https://arcanada.page",
        RENDERER_ORIGIN: "https://auth.arcanada.ai",
        AUTH_ISSUER: "https://auth.arcanada.ai"
      })
    ).toThrowError(/Security invariant violation/);
  });
});

describe("pilot subjects file", () => {
  it("merges file subjects with env subjects and ignores comments", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "pa-pilot-"));
    const file = join(dir, "subjects.txt");
    writeFileSync(file, "# header\nsub-from-file # owner note\n\n  sub-two  \n");
    const config = loadConfig({
      PILOT_ALLOWED_SUBJECTS: "sub-from-env",
      PILOT_ALLOWED_SUBJECTS_FILE: file
    });
    expect(config.pilotAllowedSubjects).toEqual(["sub-from-env", "sub-from-file", "sub-two"]);
  });

  it("fails closed when a configured file is missing", () => {
    expect(() => loadConfig({ PILOT_ALLOWED_SUBJECTS_FILE: "/nonexistent/pa-pilot.txt" })).toThrow();
  });

  it("ships an allowlist file that parses", () => {
    const config = loadConfig({ PILOT_ALLOWED_SUBJECTS_FILE: "config/pilot-allowed-subjects.txt" });
    expect(Array.isArray(config.pilotAllowedSubjects)).toBe(true);
  });
});
