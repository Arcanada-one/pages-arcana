import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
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
import { SlidingWindowRateLimiter } from "../storage/rate-limiter.js";
import { PilotMetrics } from "../storage/metrics.js";
import { escapeHtml } from "../sanitizer/components.js";
import { BUILD_COMMIT, SERVICE_NAME, SERVICE_VERSION } from "../version.js";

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
    ttlDays: z.number().int().min(1).max(365).optional()
  })
  .strict();

const SharePageBodySchema = z
  .object({
    visibility: z.enum(["private", "unlisted", "public", "discoverable"]),
    rotateToken: z.boolean().optional().default(false),
    ttlDays: z.number().int().min(1).max(365).optional(),
    password: z.string().optional()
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
  const unlistedUrl =
    page.visibility === "unlisted" && page.shareToken
      ? `${renderer}/v/${page.shareToken}`
      : null;

  return {
    id: page.id,
    title: page.title,
    archetype: page.archetype,
    visibility: page.visibility,
    status: page.status,
    revision: page.revision,
    revocationEpoch: page.revocationEpoch,
    htmlBytes: page.htmlBytes,
    cssBytes: page.cssBytes,
    createdAt: new Date(page.createdAt).toISOString(),
    updatedAt: new Date(page.updatedAt).toISOString(),
    expiresAt: new Date(page.expiresAt).toISOString(),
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
      unlistedAssetUrl:
        page.visibility === "unlisted" && page.shareToken
          ? `${renderer}/v/${page.shareToken}/e/${page.revocationEpoch}/assets/${a.id}`
          : null
    }))
  };
}

function buildLandingStubHtml(config: AppConfig): string {
  const betaBadge = config.publicBetaUploadsEnabled
    ? "Free Beta"
    : "In Development — Internal Pilot";
  const ga4Tag = config.ga4MeasurementId
    ? `  <script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4MeasurementId)}"></script>\n  <script defer src="/ga-init.js"></script>\n`
    : "";
  const gscMeta = config.gscVerificationToken
    ? `  <meta name="google-site-verification" content="${escapeHtml(config.gscVerificationToken)}">\n`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Pages Arcana — isolated HTML/CSS artifact publishing and rendering service by Arcanada.">
${gscMeta}${ga4Tag}  <title>Pages Arcana — Isolated HTML/CSS Artifact Publishing</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    main { max-width: 760px; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 32px; box-shadow: 0 20px 50px rgba(0,0,0,0.35); }
    .badge { display: inline-block; font-size: 12px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; padding: 4px 10px; border-radius: 999px; background: #1d4ed8; color: #eff6ff; margin-bottom: 16px; }
    h1 { margin: 0 0 12px; font-size: 28px; color: #f8fafc; }
    h2 { margin: 0 0 10px; font-size: 16px; color: #fed7aa; }
    p { line-height: 1.6; color: #cbd5e1; margin: 0 0 14px; }
    ul { margin: 0 0 20px; padding-left: 20px; color: #cbd5e1; line-height: 1.7; }
    .disclosure { margin: 22px 0; padding: 18px 20px; border-radius: 10px; background: #2c1810; border: 1px solid #9a3412; border-left: 4px solid #f97316; }
    .disclosure p { font-size: 14px; color: #ffedd5; margin: 0 0 10px; }
    .disclosure hr { border: 0; border-top: 1px solid #7c2d12; margin: 12px 0; }
    .disclosure-actions { margin-top: 14px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
    .btn-decline { display: inline-block; padding: 10px 16px; border-radius: 8px; background: #dc2626; color: #ffffff !important; font-weight: 600; font-size: 14px; text-decoration: none; }
    .btn-decline:hover { background: #b91c1c; text-decoration: none; }
    footer.meta { font-size: 13px; color: #94a3b8; border-top: 1px solid #334155; padding-top: 16px; margin-top: 20px; }
    footer.meta p { font-size: 12px; color: #94a3b8; margin: 0 0 8px; }
    a { color: #93c5fd; text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <main>
    <span class="badge">${betaBadge}</span>
    <h1>Pages Arcana</h1>
    <p>Standalone HTML/CSS publishing and origin-isolated rendering service for dashboards, analytical reports, infographics, and static prototypes created by registered users and their authorized agents.</p>
    <ul>
      <li>Strict zero-JavaScript HTML/CSS sanitization with curated first-party declarative components</li>
      <li>Bounded raster image uploads validated by binary signatures</li>
      <li>Private by default with opaque, immediately revocable unlisted links</li>
      <li>Dedicated renderer origin isolated from Auth Arcana and administrative sessions</li>
    </ul>

    <section class="disclosure" role="region" aria-label="No-Privacy and Analytics Disclosure">
      <h2>No Privacy or Confidentiality &middot; Отсутствие приватности и сбор аналитики</h2>
      <p><strong>EN:</strong> Using Pages Arcana means accepting the <strong>complete absence of privacy and confidentiality</strong>. Visit analytics and usage data are collected (including via Google Analytics / Google services, which may process and share data with third parties), and hosted content may be read or processed by the platform. This applies to <strong>all pages</strong> &mdash; including private/unlisted pages shared only by link and pages shared with specific Arcanada ecosystem users (contacts/friends). Pages Arcana is a demonstration and showcase platform, not confidential storage. If this does not suit you, do not use the service and delete your materials.</p>
      <hr>
      <p lang="ru"><strong>RU:</strong> Использование Pages Arcana означает согласие с <strong>полным отсутствием приватности и конфиденциальности</strong>. Собираются данные о посещениях и использовании (включая Google Analytics / сервисы Google, которые могут обрабатывать и передавать данные третьим лицам), а размещённый контент может читаться и обрабатываться платформой. Это относится ко <strong>всем страницам</strong> &mdash; включая приватные/неиндексируемые страницы, доступные только по ссылке, и страницы, которыми вы делитесь с конкретными пользователями экосистемы Arcanada (контактами/друзьями). Pages Arcana &mdash; демонстрационная и витринная платформа, а не конфиденциальное хранилище. Если это вам не подходит, не используйте сервис и удалите свои материалы.</p>
      <div class="disclosure-actions">
        <a class="btn-decline" href="/decline">Decline and leave / Отказаться и уйти</a>
      </div>
    </section>

    <footer class="meta">
      <p>No privacy or confidentiality: analytics (incl. Google Analytics) and platform content processing apply to all pages, including unlisted and contact-shared pages. &middot; Без приватности и конфиденциальности: аналитика (вкл. Google Analytics) и обработка контента применяются ко всем страницам.</p>
      <p>
        Status: <strong>${betaBadge}</strong> &middot; Public external uploads remain disabled until internal pilot verification is complete.
        &middot; <a href="/decline">Decline and leave / Отказаться и уйти</a>
        &middot; <a href="https://arcanada.ai">arcanada.ai</a>
        &middot; <a href="https://github.com/Arcanada-one/pages-arcana">GitHub Repository</a>
      </p>
    </footer>
  </main>
</body>
</html>`;
}

export function createApiApp(deps: ApiAppDependencies): FastifyInstance {
  const { config, store, verifier, metrics, cachePurger } = deps;
  const now = deps.now ?? (() => Date.now());
  const entitlementResolver = new EntitlementResolver(config);
  const rateLimiter = new SlidingWindowRateLimiter(60_000);

  const app = Fastify({
    logger: false,
    bodyLimit: 4 * 1024 * 1024 // 4 MiB transport ceiling so base64 2 MiB images parse cleanly before quota check
  });

  // Security headers hook: applies to every response from the Control API origin.
  // Assumes no middleware rewrites request.url before this hook runs; recompute at hook time if added later.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header("X-Frame-Options", "DENY");
    if (request.url === "/" || request.url.startsWith("/?")) {
      const landingCsp = config.ga4MeasurementId
        ? "default-src 'none'; script-src 'self' https://www.googletagmanager.com; connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; img-src https://*.google-analytics.com https://*.googletagmanager.com; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
        : "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'none'";
      reply.header("Content-Security-Policy", landingCsp);
      reply.header("Cache-Control", "public, max-age=60");
    } else if (
      request.url === "/ga-init.js" ||
      request.url === "/robots.txt" ||
      request.url === "/sitemap.xml"
    ) {
      reply.header("Cache-Control", "public, max-age=300");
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
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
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
    return reply.code(500).send({ error: "INTERNAL_ERROR", message: "Unexpected internal error" });
  });

  async function authenticate(request: FastifyRequest): Promise<AuthenticatedPrincipal> {
    return verifier.verifyAuthorizationHeader(request.headers.authorization);
  }

  function collectUnlistedUrls(page: PageRecord | null | undefined, assets: AssetRecord[]): string[] {
    if (!page || !page.shareToken) return [];
    const renderer = config.rendererOrigin.replace(/\/+$/, "");
    const urls = [`${renderer}/v/${page.shareToken}`];
    for (const a of assets) {
      urls.push(`${renderer}/v/${page.shareToken}/e/${page.revocationEpoch}/assets/${a.id}`);
    }
    return urls;
  }

  async function notifyPurge(pageId: string, oldEpoch: number, purgeUrls: string[] = []): Promise<void> {
    metrics.inc("cache_purges");
    if (cachePurger) {
      await cachePurger.purgePage(pageId, oldEpoch);
    }
    if (config.cachePurgeHookUrl) {
      try {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (config.cachePurgeHookAuthToken) {
          headers.authorization = `Bearer ${config.cachePurgeHookAuthToken}`;
        }
        const isCloudflarePurge = /\/zones\/[^/]+\/purge_cache\/?$/i.test(config.cachePurgeHookUrl);
        if (isCloudflarePurge && purgeUrls.length === 0) {
          return;
        }
        const body = isCloudflarePurge
          ? JSON.stringify({ files: purgeUrls })
          : JSON.stringify({
              pageId,
              oldEpoch,
              tag: `page:${pageId}:epoch:${oldEpoch}`,
              urls: purgeUrls,
              timestamp: new Date().toISOString()
            });
        const resp = await fetch(config.cachePurgeHookUrl, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(5000)
        });
        if (resp.ok) {
          metrics.inc("cache_purge_hook_ok");
        } else {
          metrics.inc("cache_purge_hook_errors");
        }
      } catch {
        metrics.inc("cache_purge_hook_errors");
      }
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

  // Public landing stub (no non-working beta CTA)
  app.get("/", async (_request, reply) => {
    reply.type("text/html; charset=utf-8");
    return buildLandingStubHtml(config);
  });

  // First-party GA4 bootstrap script (avoids 'unsafe-inline' in landing CSP)
  app.get("/ga-init.js", async (_request, reply) => {
    if (!config.ga4MeasurementId) {
      return reply.code(404).send("Not configured");
    }
    reply.type("application/javascript; charset=utf-8");
    return `window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}gtag("js",new Date());gtag("config",${JSON.stringify(config.ga4MeasurementId)});\n`;
  });

  // Explicit Decline / Refuse redirect (works with zero JS)
  app.get("/decline", async (_request, reply) => {
    return reply.code(302).redirect(config.declineRedirectUrl);
  });

  // Search engine crawl policy: index landing page only; keep API & viewer paths out of search
  app.get("/robots.txt", async (_request, reply) => {
    const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
    reply.type("text/plain; charset=utf-8");
    return [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "Disallow: /v/",
      "Disallow: /p/",
      "Disallow: /decline",
      `Sitemap: ${apiOrigin}/sitemap.xml`,
      ""
    ].join("\n");
  });

  app.get("/sitemap.xml", async (_request, reply) => {
    const apiOrigin = config.apiOrigin.replace(/\/+$/, "");
    reply.type("application/xml; charset=utf-8");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${escapeHtml(apiOrigin)}/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;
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
        remainingPages: Math.max(0, config.maxActivePagesPerAccount - activePages)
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

    const rl = rateLimiter.consume(`write:${principal.sub}`, config.rateLimitWritesPerMin);
    if (!rl.allowed) {
      metrics.inc("rate_limit_denied");
      reply.header("Retry-After", String(rl.retryAfterSeconds));
      return reply.code(429).send({
        error: "RATE_LIMIT_EXCEEDED",
        message: "Write rate limit exceeded",
        retryAfterSeconds: rl.retryAfterSeconds
      });
    }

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

    const page = store.createPage({
      ownerSub: principal.sub,
      title: body.title,
      archetype: body.archetype,
      html: body.html,
      css: body.css,
      ttlDays: body.ttlDays
    });
    metrics.inc("pages_created");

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

    const rl = rateLimiter.consume(`write:${principal.sub}`, config.rateLimitWritesPerMin);
    if (!rl.allowed) {
      metrics.inc("rate_limit_denied");
      reply.header("Retry-After", String(rl.retryAfterSeconds));
      return reply.code(429).send({
        error: "RATE_LIMIT_EXCEEDED",
        message: "Write rate limit exceeded",
        retryAfterSeconds: rl.retryAfterSeconds
      });
    }

    const body = UpdatePageBodySchema.parse(request.body);
    const updated = store.updatePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub,
      ...body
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
    const existing = store.getPageForOwner(request.params.pageId, principal.sub);
    const purgeUrls = collectUnlistedUrls(existing, store.listAssetsForPage(existing.id));
    const { oldEpoch } = store.deletePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub
    });
    metrics.inc("pages_deleted");
    await notifyPurge(request.params.pageId, oldEpoch, purgeUrls);
    return { deleted: true, pageId: request.params.pageId, invalidatedEpoch: oldEpoch };
  });

  // Toggle private <-> unlisted sharing
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/share", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:share");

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

    const { page, revokedEpochFrom } = store.setSharing({
      pageId: request.params.pageId,
      ownerSub: principal.sub,
      visibility: body.visibility,
      rotateToken: body.rotateToken,
      ttlDays: body.ttlDays
    });
    if (revokedEpochFrom !== null) {
      await notifyPurge(page.id, revokedEpochFrom, prevUrls);
    }
    metrics.inc(body.visibility === "unlisted" ? "pages_shared_unlisted" : "pages_set_private");
    return serializePage(page, store.listAssetsForPage(page.id), config);
  });

  // Immediate revocation of share link + media + cache
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/revoke", async (request) => {
    const principal = await authenticate(request);
    entitlementResolver.requireScope(principal, "pages:share");

    const beforeRevoke = store.getPageForOwner(request.params.pageId, principal.sub);
    const prevUrls = collectUnlistedUrls(beforeRevoke, store.listAssetsForPage(beforeRevoke.id));

    const { page, event } = store.revokePage({
      pageId: request.params.pageId,
      ownerSub: principal.sub
    });
    metrics.inc("pages_revoked");
    await notifyPurge(page.id, event.oldEpoch, prevUrls);

    return {
      revoked: true,
      pageId: page.id,
      visibility: page.visibility,
      oldEpoch: event.oldEpoch,
      newEpoch: event.newEpoch,
      revokedAt: new Date(event.createdAt).toISOString(),
      cachePurged: true
    };
  });

  // Upload bounded raster asset (JSON base64)
  app.post<{ Params: { pageId: string } }>("/api/v1/pages/:pageId/assets", async (request, reply) => {
    const principal = await authenticate(request);
    entitlementResolver.requireUploadAdmission(principal);

    const rl = rateLimiter.consume(`upload:${principal.sub}`, config.rateLimitUploadsPerMin);
    if (!rl.allowed) {
      metrics.inc("rate_limit_denied");
      reply.header("Retry-After", String(rl.retryAfterSeconds));
      return reply.code(429).send({
        error: "RATE_LIMIT_EXCEEDED",
        message: "Asset upload rate limit exceeded",
        retryAfterSeconds: rl.retryAfterSeconds
      });
    }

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
