import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AuthArcanaVerifier } from "../auth/verifier.js";
import { EntitlementResolver } from "../auth/entitlement.js";
import { AuthError, type AuthenticatedPrincipal } from "../auth/types.js";
import {
  PagesStore,
  StoreError,
  type AssetRecord,
  type PageRecord
} from "../storage/sqlite-store.js";
import {
  RasterValidationError,
  sanitizeAssetFilename,
  validateRasterBuffer
} from "../storage/raster.js";
import { RateLimitError, SlidingWindowRateLimiter } from "../storage/rate-limiter.js";
import { assertRenderableContent, ContentValidationError } from "../sanitizer/content-guard.js";
import { PurgeQueue, type PurgeOutcome } from "./purge-queue.js";
import { clientAddress, quietNotFound } from "../logging.js";
import { PilotMetrics } from "../storage/metrics.js";
import { escapeHtml } from "../sanitizer/components.js";
import { getDefaultOgImagePng } from "../sanitizer/og-image.js";
import { BUILD_COMMIT, SERVICE_NAME, SERVICE_VERSION } from "../version.js";
import {
  buildLandingHtml,
  buildSiteUiScript,
  resolveVisitorLocale,
  SUPPORTED_LANGS
} from "./landing.js";
import { buildLandingCss } from "./landing-styles.js";
import { buildAnalyticsConsentScript } from "./analytics-consent.js";
import { buildLlmsTxt } from "./llms.js";

export interface CachePurgeNotifier {
  purgePage(pageId: string, oldEpoch: number): void | Promise<void>;
}

export interface ApiAppDependencies {
  config: AppConfig;
  store: PagesStore;
  verifier: AuthArcanaVerifier;
  metrics: PilotMetrics;
  cachePurger?: CachePurgeNotifier;
  now?: () => number;
  /** Fastify logger options (server.ts passes the redacting pino setup); tests default to no logger. */
  logger?: FastifyServerOptions["logger"];
}

export const CURATED_COMPONENT_CATALOG = [
  {
    tag: "pa-kpi-grid",
    description: "Responsive grid container for metric cards (columns=2|3|4)",
    attributes: ["columns"]
  },
  {
    tag: "pa-metric",
    description: "Single KPI metric card with label, value, optional delta and tone (neutral|positive|warning|critical)",
    attributes: ["label", "value", "delta", "tone"]
  },
  {
    tag: "pa-callout",
    description: "Highlighted notice box for reports and prototypes (tone=info|success|warning|danger, title)",
    attributes: ["tone", "title"]
  },
  {
    tag: "pa-bar-chart",
    description: "Pure-CSS horizontal bar chart container (title); contains <pa-bar> items",
    attributes: ["title"]
  },
  {
    tag: "pa-bar",
    description: "Single horizontal bar row inside <pa-bar-chart> (label, value, percent 0-100, display)",
    attributes: ["label", "value", "percent", "display"]
  },
  {
    tag: "pa-timeline",
    description: "Vertical milestone timeline container; contains <pa-milestone> items",
    attributes: ["title"]
  },
  {
    tag: "pa-milestone",
    description: "Single milestone entry inside <pa-timeline> (date, title, status=done|active|planned)",
    attributes: ["date", "title", "status"]
  },
  {
    tag: "pa-badge",
    description: "Inline status badge (tone=neutral|info|success|warning|danger)",
    attributes: ["tone"]
  }
] as const;

const CreatePageBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    archetype: z.enum(["dashboard", "report", "infographic", "prototype", "custom"]).default("custom"),
    html: z.string(),
    css: z.string().default(""),
    ttlDays: z.number().int().min(1).max(365).optional(),
    permanent: z.boolean().optional(),
    // Explicitly detect deferred fields so callers receive a clear refusal instead of silent ignore
    visibility: z.string().optional(),
    password: z.string().optional(),
    discoverable: z.boolean().optional()
  })
  .strict();

const UpdatePageBodySchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    archetype: z.enum(["dashboard", "report", "infographic", "prototype", "custom"]).optional(),
    html: z.string().optional(),
    css: z.string().optional(),
    ttlDays: z.number().int().min(1).max(365).optional(),
    permanent: z.boolean().optional()
  })
  .strict();

const SharePageBodySchema = z
  .object({
    visibility: z.enum(["private", "unlisted", "public", "discoverable"]),
    rotateToken: z.boolean().optional().default(false),
    ttlDays: z.number().int().min(1).max(365).optional(),
    permanent: z.boolean().optional(),
    password: z.string().optional()
  })
  .strict();

const AccountSettingsBodySchema = z
  .object({
    customFooterText: z.string().trim().min(1).max(160).nullable(),
    customFooterUrl: z
      .string()
      .trim()
      .url()
      .max(512)
      .refine((v) => /^https:\/\//i.test(v), "Custom footer URL must use https://")
      .nullable()
      .optional()
  })
  .strict();

const UploadAssetJsonSchema = z
  .object({
    filename: z.string().min(1).max(128),
    mimeType: z.string().optional(),
    contentBase64: z.string().min(1)
  })
  .strict();

function serializePage(page: PageRecord, assets: AssetRecord[], config: AppConfig) {
  const renderer = config.rendererOrigin.replace(/\/+$/, "");
  const shortCode = page.visibility === "unlisted" ? page.shortCode : null;
  const unlistedUrl = shortCode ? `${renderer}/${shortCode}` : null;

  return {
    id: page.id,
    title: page.title,
    archetype: page.archetype,
    visibility: page.visibility,
    status: page.status,
    revision: page.revision,
    revocationEpoch: page.revocationEpoch,
    shortCode,
    shareUrl: unlistedUrl,
    htmlBytes: page.htmlBytes,
    cssBytes: page.cssBytes,
    createdAt: new Date(page.createdAt).toISOString(),
    updatedAt: new Date(page.updatedAt).toISOString(),
    permanent: page.permanent,
    viewCount: page.viewCount,
    expiresAt: page.expiresAt ? new Date(page.expiresAt).toISOString() : null,
    revokedAt: page.revokedAt ? new Date(page.revokedAt).toISOString() : null,
    links: {
      rendererOrigin: renderer,
      privatePreview: `${renderer}/p/${page.id}`,
      unlisted: unlistedUrl
    },
    assets: assets.map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      width: a.width,
      height: a.height,
      sha256: a.sha256,
      reference: `asset://${a.id}`,
      unlistedAssetUrl: shortCode
        ? `${renderer}/a/${shortCode}/${page.revocationEpoch}/${a.id}`
        : null
    }))
  };
}

/**
 * Extracts a safe query string (starting with `?`) from a raw request URL for
 * same-origin relative redirects. Drops bare `?`, fragments, any query over 2048 bytes
 * and any query that is not printable ASCII (control characters including CR/LF; the
 * HTTP parser already refuses raw non-ASCII bytes, so encoded values arrive as `%XX`).
 */
function extractSafeQuery(rawUrl: string): string {
  const qIndex = rawUrl.indexOf("?");
  if (qIndex < 0 || qIndex === rawUrl.length - 1) return "";
  const hashIndex = rawUrl.indexOf("#", qIndex);
  const rawQuery = hashIndex >= 0 ? rawUrl.slice(qIndex, hashIndex) : rawUrl.slice(qIndex);
  if (rawQuery.length <= 1 || rawQuery.length > 2049 || /[^\x21-\x7e]/.test(rawQuery)) return "";
  return rawQuery;
}

export function createApiApp(deps: ApiAppDependencies): FastifyInstance {
  const { config, store, verifier, metrics, cachePurger } = deps;
  const now = deps.now ?? (() => Date.now());
  const entitlementResolver = new EntitlementResolver(config);
  const rateLimiter = new SlidingWindowRateLimiter(60_000);

  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 4 * 1024 * 1024 // 4 MiB transport ceiling so base64 2 MiB images parse cleanly before quota check
  });

  // PA-SEC-12: security-relevant actions as structured log lines (event "pages_security").
  function securityEvent(request: FastifyRequest, action: string, fields: Record<string, unknown> = {}): void {
    request.log.info({ event: "pages_security", action, ip: clientAddress(request), ...fields }, action);
  }

  quietNotFound(app);

  // PA-SEC-07: /api routes are limited per client address and authenticated in onRequest, before the body is read.
  const principals = new WeakMap<FastifyRequest, AuthenticatedPrincipal>();
  const PUBLIC_API_PATHS = new Set(["/api/v1/components"]);
  app.addHook("onRequest", async (request, reply) => {
    // Decide by the matched route, not the raw URL text, so an encoded path cannot skip the hook.
    let pathname = request.routeOptions.url;
    if (!pathname) {
      const raw = request.url.split("?", 1)[0] ?? request.url;
      try {
        pathname = decodeURIComponent(raw);
      } catch {
        pathname = raw;
      }
    }
    if (!pathname.toLowerCase().startsWith("/api/")) return;
    const ip = clientAddress(request);
    const perIp = rateLimiter.consume(`ip:${ip}`, config.rateLimitPerIpPerMin);
    if (!perIp.allowed) {
      metrics.inc("rate_limit_denied");
      securityEvent(request, "rate_limited", { scope: "ip" });
      return sendRateLimited(reply, "RATE_LIMIT_EXCEEDED", "Too many requests from this address", perIp.retryAfterSeconds);
    }
    if (PUBLIC_API_PATHS.has(pathname)) return;
    // Too many failed authentications from this address: refuse tokens that need a remote introspection call.
    // Signed tokens are still checked locally, so a shared egress address cannot lock out every caller behind it.
    const opaque = /^Bearer\s+arc_(pat|api)_/i.test(request.headers.authorization ?? "");
    if (opaque && rateLimiter.peek(`authfail:${ip}`) >= config.rateLimitAuthFailuresPerIpPerMin) {
      metrics.inc("rate_limit_denied");
      return sendRateLimited(reply, "AUTH_RATE_LIMITED", "Too many failed authentications from this address", 60);
    }
    try {
      principals.set(request, await verifier.verifyAuthorizationHeader(request.headers.authorization));
    } catch (err) {
      if (err instanceof AuthError) {
        rateLimiter.consume(`authfail:${ip}`, Number.MAX_SAFE_INTEGER);
        metrics.inc(err.statusCode === 401 ? "auth_denied_401" : "auth_denied_403");
        securityEvent(request, "auth_denied", { code: err.code });
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  function sendRateLimited(reply: FastifyReply, code: string, message: string, retryAfterSeconds: number) {
    reply.header("Retry-After", String(retryAfterSeconds));
    return reply.code(429).send({ error: code, message, retryAfterSeconds });
  }

  /** Per-subject limit for state-changing routes; throws RateLimitError (answered 429 by the error handler). */
  function enforceSubjectLimit(kind: "write" | "upload", sub: string): void {
    const limit = kind === "upload" ? config.rateLimitUploadsPerMin : config.rateLimitWritesPerMin;
    const rl = rateLimiter.consume(`${kind}:${sub}`, limit);
    if (!rl.allowed) {
      metrics.inc("rate_limit_denied");
      throw new RateLimitError(
        "RATE_LIMIT_EXCEEDED",
        kind === "upload" ? "Asset upload rate limit exceeded" : "Write rate limit exceeded",
        rl.retryAfterSeconds
      );
    }
  }

  const isCloudflarePurge = /\/zones\/[^/]+\/purge_cache\/?$/i.test(config.cachePurgeHookUrl);
  const purgeQueue = new PurgeQueue({
    minIntervalMs: config.purgeMinIntervalMs,
    onDropped: (n) => metrics.inc("cache_purge_dropped", n),
    send: async (urls) => {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (config.cachePurgeHookAuthToken) headers.authorization = `Bearer ${config.cachePurgeHookAuthToken}`;
      try {
        const resp = await fetch(config.cachePurgeHookUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({ files: urls }),
          signal: AbortSignal.timeout(5000)
        });
        metrics.inc(resp.ok ? "cache_purge_hook_ok" : "cache_purge_hook_errors");
        return resp.ok;
      } catch {
        metrics.inc("cache_purge_hook_errors");
        return false;
      }
    }
  });

  // Security headers hook: applies to every response from the Control API origin.
  // Assumes no middleware rewrites request.url before this hook runs; recompute at hook time if added later.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    if (!reply.getHeader("cross-origin-resource-policy")) {
      reply.header("Cross-Origin-Resource-Policy", "same-origin");
    }
    reply.header("X-Frame-Options", "DENY");
    const pathname = request.url.split("?", 1)[0] ?? request.url;
    if (pathname === "/en/" || pathname === "/ru/" || pathname === "/zh-Hans/") {
      const landingCsp = config.ga4MeasurementId
        ? "default-src 'none'; script-src 'self' https://www.googletagmanager.com; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; img-src 'self' https://*.google-analytics.com https://*.googletagmanager.com; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        : "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
      reply.header("Content-Security-Policy", landingCsp);
      reply.header("Cache-Control", "public, max-age=60");
    } else if (pathname === "/") {
      reply.header("Cache-Control", "private, no-store");
      reply.header("Vary", "CF-IPCountry, Accept-Language");
    } else if (pathname === "/.well-known/visitor-locale") {
      reply.header("X-Robots-Tag", "noindex, nofollow");
      reply.header("Cache-Control", "private, no-store");
      reply.header("Vary", "CF-IPCountry, Accept-Language");
    } else if (
      pathname === "/landing.css" ||
      pathname === "/site-ui.js" ||
      pathname === "/ga-init.js" ||
      pathname === "/robots.txt" ||
      pathname === "/llms.txt" ||
      pathname === "/sitemap.xml"
    ) {
      reply.header("Cache-Control", "public, max-age=300");
    } else if (
      pathname === "/en" ||
      pathname === "/ru" ||
      pathname === "/zh-Hans" ||
      pathname === "/zh-hans" ||
      pathname === "/zh-hans/"
    ) {
      reply.header("Cache-Control", extractSafeQuery(request.url) ? "private, no-store" : "public, max-age=300");
    } else {
      reply.header("X-Robots-Tag", "noindex, nofollow");
      reply.header("Cache-Control", "no-store");
    }
    return payload;
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AuthError) {
      metrics.inc(err.statusCode === 401 ? "auth_denied_401" : "auth_denied_403");
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (err instanceof StoreError) {
      if (err.code.startsWith("QUOTA_")) metrics.inc("quota_rejected");
      if (err.statusCode === 403) securityEvent(_request, "cross_account_denied", { code: err.code });
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (err instanceof RateLimitError) {
      securityEvent(_request, "rate_limited", { scope: "subject", code: err.code });
      return sendRateLimited(reply, err.code, err.message, err.retryAfterSeconds);
    }
    if (err instanceof ContentValidationError) {
      metrics.inc("validation_rejected");
      return reply.code(400).send({ error: err.code, message: err.message });
    }
    if (err instanceof RasterValidationError) {
      metrics.inc("asset_validation_rejected");
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (err instanceof z.ZodError) {
      metrics.inc("validation_rejected");
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "Request body failed schema validation",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
      });
    }
    // PA-SEC-12: framework client errors keep their status (malformed JSON 400, oversized body 413, ...).
    const status = (err as { statusCode?: unknown }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      metrics.inc("client_error");
      const code = (err as { code?: unknown }).code;
      return reply.code(status).send({
        error: typeof code === "string" ? code : "BAD_REQUEST",
        message: (err as Error).message
      });
    }
    _request.log.error({ err }, "unhandled error");
    return reply.code(500).send({ error: "INTERNAL_ERROR", message: "Unexpected internal error" });
  });

  async function authenticate(request: FastifyRequest): Promise<AuthenticatedPrincipal> {
    return principals.get(request) ?? verifier.verifyAuthorizationHeader(request.headers.authorization);
  }

  function collectUnlistedUrls(page: PageRecord | null | undefined, assets: AssetRecord[]): string[] {
    if (!page) return [];
    const renderer = config.rendererOrigin.replace(/\/+$/, "");
    const urls: string[] = [];
    if (page.shortCode) {
      // The shared address and the framed document are two addresses at the edge.
      urls.push(`${renderer}/${page.shortCode}`, `${renderer}/${page.shortCode}?frame=1`);
      for (const a of assets) {
        urls.push(`${renderer}/a/${page.shortCode}/${page.revocationEpoch}/${a.id}`);
      }
    }
    if (page.shareToken) {
      urls.push(`${renderer}/v/${page.shareToken}`);
      for (const a of assets) {
        urls.push(`${renderer}/v/${page.shareToken}/e/${page.revocationEpoch}/assets/${a.id}`);
      }
    }
    return urls;
  }

  /** Drops the in-memory render and asks the edge to forget the old URLs; returns what happened at the edge. */
  async function notifyPurge(pageId: string, oldEpoch: number, purgeUrls: string[] = []): Promise<PurgeOutcome | "none"> {
    metrics.inc("cache_purges");
    if (cachePurger) {
      await cachePurger.purgePage(pageId, oldEpoch);
    }
    if (!config.cachePurgeHookUrl) return "none";
    if (isCloudflarePurge) {
      if (purgeUrls.length === 0) return "none";
      return purgeQueue.enqueue(purgeUrls, config.purgeWaitMs);
    }
    // Generic (non-Cloudflare) hook: one call per event, same contract as before.
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (config.cachePurgeHookAuthToken) headers.authorization = `Bearer ${config.cachePurgeHookAuthToken}`;
      const resp = await fetch(config.cachePurgeHookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          pageId,
          oldEpoch,
          tag: `page:${pageId}:epoch:${oldEpoch}`,
          urls: purgeUrls,
          timestamp: new Date().toISOString()
        }),
        signal: AbortSignal.timeout(5000)
      });
      metrics.inc(resp.ok ? "cache_purge_hook_ok" : "cache_purge_hook_errors");
      return resp.ok ? "purged" : "failed";
    } catch {
      metrics.inc("cache_purge_hook_errors");
      return "failed";
    }
  }

  // Public health & readiness
  app.get("/health", async () => ({
    status: "ok",
    service: SERVICE_NAME,
    role: "api",
    version: SERVICE_VERSION,
    commit: BUILD_COMMIT,
    publicBetaUploadsEnabled: config.publicBetaUploadsEnabled
  }));

  app.get("/ready", async () => {
    const stats = store.storageStats();
    return {
      status: "ready",
      service: SERVICE_NAME,
      role: "api",
      version: SERVICE_VERSION,
      commit: BUILD_COMMIT,
      rendererOrigin: config.rendererOrigin,
      publicBetaUploadsEnabled: config.publicBetaUploadsEnabled,
      cachePurgeHookConfigured: Boolean(config.cachePurgeHookUrl),
      ga4Configured: Boolean(config.ga4MeasurementId),
      activePages: stats.activePages
    };
  });

  // Root language redirect (302 based on trusted CF-IPCountry / Accept-Language, private no-store, no Set-Cookie)
  app.get("/", async (request, reply) => {
    const resolved = resolveVisitorLocale({
      cfIpCountry: request.headers["cf-ipcountry"],
      acceptLanguage: request.headers["accept-language"]
    });
    if (resolved.country) {
      reply.header("X-Visitor-Country", resolved.country);
    }
    reply.header("X-Selected-Language", resolved.language);
    reply.header("Content-Language", resolved.language);
    reply.header("Vary", "CF-IPCountry, Accept-Language");
    reply.header("Cache-Control", "private, no-store");
    return reply.code(302).redirect(`/${resolved.language}/${extractSafeQuery(request.url)}`);
  });

  // Canonical trailing-slash redirects for localized landing routes (preserving query string)
  app.get("/en", async (request, reply) => reply.code(301).redirect(`/en/${extractSafeQuery(request.url)}`));
  app.get("/ru", async (request, reply) => reply.code(301).redirect(`/ru/${extractSafeQuery(request.url)}`));
  app.get("/zh-Hans", async (request, reply) => reply.code(301).redirect(`/zh-Hans/${extractSafeQuery(request.url)}`));
  app.get("/zh-hans", async (request, reply) => reply.code(301).redirect(`/zh-Hans/${extractSafeQuery(request.url)}`));
  app.get("/zh-hans/", async (request, reply) => reply.code(301).redirect(`/zh-Hans/${extractSafeQuery(request.url)}`));

  // Single-language localized landing pages (strictly EN on /en/, RU on /ru/, zh-Hans on /zh-Hans/, no Set-Cookie)
  app.get("/en/", async (_request, reply) => {
    reply.header("Content-Language", "en");
    reply.type("text/html; charset=utf-8");
    return buildLandingHtml(config, "en");
  });

  app.get("/ru/", async (_request, reply) => {
    reply.header("Content-Language", "ru");
    reply.type("text/html; charset=utf-8");
    return buildLandingHtml(config, "ru");
  });

  app.get("/zh-Hans/", async (_request, reply) => {
    reply.header("Content-Language", "zh-Hans");
    reply.type("text/html; charset=utf-8");
    return buildLandingHtml(config, "zh-Hans");
  });

  // External landing stylesheet (strict CSP: style-src 'self', zero unsafe-inline)
  app.get("/landing.css", async (_request, reply) => {
    reply.type("text/css; charset=utf-8");
    return buildLandingCss();
  });

  // Same-origin IP-based visitor locale endpoint (§3A): GET & HEAD, private no-store, no Set-Cookie, no raw IP
  app.get("/.well-known/visitor-locale", async (request, reply) => {
    const resolved = resolveVisitorLocale({
      cfIpCountry: request.headers["cf-ipcountry"],
      acceptLanguage: request.headers["accept-language"]
    });
    if (resolved.country) {
      reply.header("X-Visitor-Country", resolved.country);
    }
    reply.header("X-Selected-Language", resolved.language);
    reply.header("Content-Language", resolved.language);
    reply.header("Vary", "CF-IPCountry, Accept-Language");
    reply.header("Cache-Control", "private, no-store");
    return {
      country: resolved.country,
      language: resolved.language,
      supportedLanguages: SUPPORTED_LANGS,
      source: resolved.source
    };
  });

  // First-party anti-FOUC theme + language switcher script (strict CSP, zero inline scripts)
  app.get("/site-ui.js", async (_request, reply) => {
    reply.type("application/javascript; charset=utf-8");
    return buildSiteUiScript();
  });

  // First-party analytics consent script (avoids 'unsafe-inline' in landing CSP)
  app.get("/ga-init.js", async (_request, reply) => {
    if (!config.ga4MeasurementId) {
      return reply.code(404).send("Not configured");
    }
    reply.type("application/javascript; charset=utf-8");
    return buildAnalyticsConsentScript(config.ga4MeasurementId);
  });

  // Explicit Decline / Refuse redirect (works with zero JS)
  app.get("/decline", async (_request, reply) => {
    return reply.code(302).redirect(config.declineRedirectUrl);
  });

  // Search engine crawl policy: index landing pages only; keep API & viewer paths out of search
  app.get("/robots.txt", async (_request, reply) => {
    const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
    reply.type("text/plain; charset=utf-8");
    return [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "Disallow: /a/",
      "Disallow: /v/",
      "Disallow: /p/",
      "Disallow: /decline",
      `Sitemap: ${apiOrigin}/sitemap.xml`,
      ""
    ].join("\n");
  });

  app.get("/llms.txt", async (_request, reply) => {
    reply.type("text/plain; charset=utf-8");
    return buildLlmsTxt(config.apiOrigin);
  });

  app.get("/sitemap.xml", async (_request, reply) => {
    const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
    const enUrl = escapeHtml(`${apiOrigin}/en/`);
    const ruUrl = escapeHtml(`${apiOrigin}/ru/`);
    const zhUrl = escapeHtml(`${apiOrigin}/zh-Hans/`);
    const alternateBlock = `    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}" />
    <xhtml:link rel="alternate" hreflang="ru" href="${ruUrl}" />
    <xhtml:link rel="alternate" hreflang="zh-Hans" href="${zhUrl}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${enUrl}" />`;
    reply.type("application/xml; charset=utf-8");
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${enUrl}</loc>
${alternateBlock}
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${ruUrl}</loc>
${alternateBlock}
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${zhUrl}</loc>
${alternateBlock}
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`;
  });

  // Default Open Graph preview image (single-domain arcanada.page/og-default.png, PA-22)
  app.get("/og-default.png", async (_request, reply) => {
    reply.header("Cross-Origin-Resource-Policy", "cross-origin");
    reply.header("Cache-Control", "public, max-age=86400");
    reply.type("image/png");
    return reply.send(getDefaultOgImagePng());
  });

  // Curated component catalog (public metadata)
  app.get("/api/v1/components", async () => ({
    components: CURATED_COMPONENT_CATALOG,
    userJavaScriptAllowed: false
  }));

  // Caller entitlement & quota inspection
  app.get("/api/v1/entitlement", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    const entitlement = entitlementResolver.resolve(principal);
    const activePages = store.countActivePagesForOwner(principal.sub);
    return {
      entitlement,
      usage: {
        activePages,
        remainingPages: Math.max(0, entitlement.limits.maxActivePagesPerAccount - activePages)
      }
    };
  });

  // Producer-owned versioned Custodium personal read contract (PA-05 C126/C261):
  // root sub derived from verified principal.sub, closed allowlist envelope, no-store, read-only.
  app.get("/api/v1/custodium/entitlement", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    if (typeof principal.sub !== "string" || principal.sub.length < 1 || principal.sub.length > 256) {
      throw new AuthError(401, "AUTH_INVALID_SUBJECT", "Verified subject must be 1-256 characters");
    }
    const entitlement = entitlementResolver.resolve(principal);
    const activePages = store.countActivePagesForOwner(principal.sub, now());
    const maxActivePagesPerAccount = entitlement.limits.maxActivePagesPerAccount;
    reply.header("Cache-Control", "no-store");
    reply.header("Vary", "Authorization");
    return {
      schema: "pages.custodium-entitlement/1" as const,
      sub: principal.sub,
      entitlement: {
        sub: principal.sub,
        tier: entitlement.tier,
        limits: {
          maxActivePagesPerAccount
        }
      },
      usage: {
        activePages,
        remainingPages: Math.max(0, maxActivePagesPerAccount - activePages)
      }
    };
  });

  // Create page (private by default)
  app.post("/api/v1/pages", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireUploadAdmission(principal);

    enforceSubjectLimit("write", principal.sub);

    const body = CreatePageBodySchema.parse(request.body);
    if (body.password !== undefined) {
      return reply.code(400).send({
        error: "DEFERRED_FEATURE",
        message: "Password-protected pages are deferred until after free beta validation"
      });
    }
    if (body.discoverable === true || body.visibility === "public" || body.visibility === "discoverable") {
      return reply.code(400).send({
        error: "DEFERRED_FEATURE",
        message: "Discoverable public publication is deferred; pages default to private with revocable unlisted sharing"
      });
    }
    if (body.visibility !== undefined && body.visibility !== "private") {
      return reply.code(400).send({
        error: "PRIVATE_BY_DEFAULT",
        message: "New pages are always created private; call POST /api/v1/pages/:pageId/share with pages:share scope to enable unlisted sharing"
      });
    }

    assertRenderableContent({ html: body.html, css: body.css });
    if (body.permanent === true) {
      entitlementResolver.requirePermanentStorage(principal);
    }
    const entitlement = entitlementResolver.resolve(principal);
    const permanent = body.permanent !== undefined ? body.permanent : entitlement.features.permanentStorageDefault;
    const page = store.createPage({
      ownerSub: principal.sub,
      title: body.title,
      archetype: body.archetype,
      html: body.html,
      css: body.css,
      ttlDays: body.ttlDays,
      permanent,
      maxHtmlBytes: entitlement.limits.maxHtmlBytes,
      maxActivePages: entitlement.limits.maxActivePagesPerAccount
    });
    metrics.inc("pages_created");
    securityEvent(request, "page_created", { sub: principal.sub, pageId: page.id });

    return reply.code(201).send(serializePage(page, [], config));
  });

  // List caller's own pages
  app.get("/api/v1/pages", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    const pages = store.listPagesForOwner(principal.sub);
    return {
      pages: pages.map((p) => serializePage(p, store.listAssetsForPage(p.id), config))
    };
  });

  // Get single page metadata (owner only)
  app.get<{ Params: { pageId: string } }>("/api/v1/pages/:pageId", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    const page = store.getPageForOwner(request.params.pageId, principal.sub);
    return serializePage(page, store.listAssetsForPage(page.id), config);
  });

  // Update page HTML/CSS/title/TTL (owner only)
  app.put<{ Params: { pageId: string } }>("/api/v1/pages/:pageId", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireUploadAdmission(principal);

    enforceSubjectLimit("write", principal.sub);

    const body = UpdatePageBodySchema.parse(request.body);
    if (body.permanent === true) {
      entitlementResolver.requirePermanentStorage(principal);
    }
    assertRenderableContent({ html: body.html, css: body.css });
    const entitlement = entitlementResolver.resolve(principal);
    const updated = store.updatePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub,
      ...body,
      maxHtmlBytes: entitlement.limits.maxHtmlBytes
    });
    const updatedAssets = store.listAssetsForPage(updated.id);
    metrics.inc("pages_updated");
    await notifyPurge(updated.id, updated.revocationEpoch, collectUnlistedUrls(updated, updatedAssets));
    return serializePage(updated, updatedAssets, config);
  });

  // Delete page & assets immediately
  app.delete<{ Params: { pageId: string } }>("/api/v1/pages/:pageId", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:write");
    enforceSubjectLimit("write", principal.sub);
    const existing = store.getPageForOwner(request.params.pageId, principal.sub);
    const purgeUrls = collectUnlistedUrls(existing, store.listAssetsForPage(existing.id));
    const { oldEpoch } = store.deletePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub
    });
    metrics.inc("pages_deleted");
    securityEvent(request, "page_deleted", { sub: principal.sub, pageId: request.params.pageId });
    await notifyPurge(request.params.pageId, oldEpoch, purgeUrls);
    return { deleted: true, pageId: request.params.pageId, invalidatedEpoch: oldEpoch };
  });

  // Toggle private <-> unlisted sharing
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/share", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:share");
    enforceSubjectLimit("write", principal.sub);

    const body = SharePageBodySchema.parse(request.body);
    if (body.password !== undefined) {
      return reply.code(400).send({
        error: "DEFERRED_FEATURE",
        message: "Password-protected sharing is deferred"
      });
    }
    if (body.visibility === "public" || body.visibility === "discoverable") {
      return reply.code(400).send({
        error: "DEFERRED_FEATURE",
        message: "Discoverable public publication is deferred; only 'private' and 'unlisted' are supported"
      });
    }

    const beforeShare = store.getPageForOwner(request.params.pageId, principal.sub);
    const beforeAssets = store.listAssetsForPage(beforeShare.id);
    const prevUrls = collectUnlistedUrls(beforeShare, beforeAssets);

    if (body.permanent === true) {
      entitlementResolver.requirePermanentStorage(principal);
    }
    const { page, revokedEpochFrom } = store.setSharing({
      pageId: request.params.pageId,
      ownerSub: principal.sub,
      visibility: body.visibility,
      rotateToken: body.rotateToken,
      ttlDays: body.ttlDays,
      permanent: body.permanent
    });
    if (revokedEpochFrom !== null) {
      await notifyPurge(page.id, revokedEpochFrom, prevUrls);
    }
    metrics.inc(body.visibility === "unlisted" ? "pages_shared_unlisted" : "pages_set_private");
    securityEvent(request, "page_sharing_changed", {
      sub: principal.sub,
      pageId: page.id,
      visibility: body.visibility,
      rotated: Boolean(body.rotateToken)
    });
    return serializePage(page, store.listAssetsForPage(page.id), config);
  });

  // Immediate revocation of share link + media + cache
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/revoke", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:share");
    enforceSubjectLimit("write", principal.sub);

    const beforeRevoke = store.getPageForOwner(request.params.pageId, principal.sub);
    const prevUrls = collectUnlistedUrls(beforeRevoke, store.listAssetsForPage(beforeRevoke.id));

    const { page, event } = store.revokePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub
    });
    metrics.inc("pages_revoked");
    securityEvent(request, "page_revoked", { sub: principal.sub, pageId: page.id });
    const edge = await notifyPurge(page.id, event.oldEpoch, prevUrls);

    return {
      revoked: true,
      pageId: page.id,
      visibility: page.visibility,
      oldEpoch: event.oldEpoch,
      newEpoch: event.newEpoch,
      revokedAt: new Date(event.createdAt).toISOString(),
      // true only when the edge confirmed (or no edge purge is configured); see edgePurge for the outcome
      cachePurged: edge === "purged" || edge === "none",
      edgePurge: edge
    };
  });

  // Upload bounded raster asset (JSON base64)
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/assets", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireUploadAdmission(principal);

    enforceSubjectLimit("upload", principal.sub);

    const body = UploadAssetJsonSchema.parse(request.body);
    const filename = sanitizeAssetFilename(body.filename);
    const data = Buffer.from(body.contentBase64, "base64");
    const validated = validateRasterBuffer(data, body.mimeType);

    const asset = store.addAsset({
      pageId: request.params.pageId,
      ownerSub: principal.sub,
      filename,
      mimeType: validated.mimeType,
      width: validated.width,
      height: validated.height,
      data
    });
    metrics.inc("assets_uploaded");

    const page = store.getPageForOwner(request.params.pageId, principal.sub);
    await notifyPurge(page.id, page.revocationEpoch, collectUnlistedUrls(page, store.listAssetsForPage(page.id)));

    return reply.code(201).send({
      id: asset.id,
      pageId: asset.pageId,
      filename: asset.filename,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      width: asset.width,
      height: asset.height,
      sha256: asset.sha256,
      reference: `asset://${asset.id}`
    });
  });

  // List page assets
  app.get<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/assets", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    const page = store.getPageForOwner(request.params.pageId, principal.sub);
    return {
      pageId: page.id,
      assets: store.listAssetsForPage(page.id).map((a) => ({
        id: a.id,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        width: a.width,
        height: a.height,
        sha256: a.sha256,
        reference: `asset://${a.id}`
      }))
    };
  });

  // Delete single asset
  app.delete<{ Params: { pageId: string; assetId: string } }>(
    "/api/v1/pages/:pageId/assets/:assetId",
    async (request) => {
      const principal = await authenticate(request);
      entitlementResolver.requireScope(principal, "pages:write");
      enforceSubjectLimit("write", principal.sub);
      const page = store.getPageForOwner(request.params.pageId, principal.sub);
      const prevUrls = collectUnlistedUrls(page, store.listAssetsForPage(page.id));
      store.deleteAsset({
        pageId: page.id,
        assetId: request.params.assetId,
        ownerSub: principal.sub
      });
      metrics.inc("assets_deleted");
      await notifyPurge(page.id, page.revocationEpoch, prevUrls);
      return { deleted: true, pageId: page.id, assetId: request.params.assetId };
    }
  );

  // Account cabinet settings: paid custom footer (PA-18)
  app.get("/api/v1/account/settings", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:read");
    const customFooterEntitled = entitlementResolver.hasCustomFooter(principal.sub);
    const settings = store.getAccountSettings(principal.sub);
    return {
      sub: principal.sub,
      customFooterEntitled,
      customFooterText: customFooterEntitled ? (settings?.customFooterText ?? null) : null,
      customFooterUrl: customFooterEntitled ? (settings?.customFooterUrl ?? null) : null
    };
  });

  app.put("/api/v1/account/settings", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:write");
    entitlementResolver.requireCustomFooter(principal);
    enforceSubjectLimit("write", principal.sub);
    const body = AccountSettingsBodySchema.parse(request.body);
    const saved = store.upsertAccountSettings({
      ownerSub: principal.sub,
      customFooterText: body.customFooterText,
      customFooterUrl: body.customFooterText ? (body.customFooterUrl ?? null) : null
    });
    for (const p of store.listPagesForOwner(principal.sub)) {
      await notifyPurge(p.id, p.revocationEpoch, collectUnlistedUrls(p, store.listAssetsForPage(p.id)));
    }
    return {
      sub: principal.sub,
      customFooterEntitled: true,
      customFooterText: saved.customFooterText,
      customFooterUrl: saved.customFooterUrl
    };
  });

  // Internal pilot & service metrics (dedicated M2M pages:ops.read scope ONLY — ordinary users denied)
  app.get("/api/v1/metrics", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireOpsMetrics(principal);
    return {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      commit: BUILD_COMMIT,
      storage: store.storageStats(),
      runtime: metrics.snapshot()
    };
  });

  return app;
}
