import crypto from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { AppConfig } from "../config.js";
import { quietNotFound } from "../logging.js";
import { AuthArcanaVerifier } from "../auth/verifier.js";
import { EntitlementResolver } from "../auth/entitlement.js";
import { AuthError } from "../auth/types.js";
import {
  PagesStore,
  SHORT_CODE_REGEX,
  type AssetRecord,
  type PageRecord
} from "../storage/sqlite-store.js";
import { PilotMetrics } from "../storage/metrics.js";
import { CURATED_COMPONENT_STYLES, escapeHtml } from "../sanitizer/components.js";
import { sanitizeCss } from "../sanitizer/css-sanitizer.js";
import { sanitizeHtml } from "../sanitizer/html-sanitizer.js";
import { RenderCache } from "./cache.js";
import { Ga4MeasurementProtocolTracker, type AnalyticsTracker } from "../analytics/ga4-mp.js";
import { BUILD_COMMIT, SERVICE_NAME, SERVICE_VERSION } from "../version.js";

export interface RendererAppDependencies {
  config: AppConfig;
  store: PagesStore;
  verifier: AuthArcanaVerifier;
  metrics: PilotMetrics;
  cache: RenderCache;
  analytics?: AnalyticsTracker;
  /** Fastify logger options (server.ts passes the redacting pino setup); tests default to no logger. */
  logger?: FastifyServerOptions["logger"];
}

function buildAssetResolver(
  page: PageRecord,
  assets: AssetRecord[],
  mode: "unlisted" | "private"
) {
  const byId = new Map<string, AssetRecord>();
  const byName = new Map<string, AssetRecord>();
  for (const a of assets) {
    byId.set(a.id, a);
    byName.set(a.filename, a);
  }

  const basePath =
    mode === "unlisted" && page.shortCode
      ? `/a/${page.shortCode}/${page.revocationEpoch}`
      : `/p/${page.id}/e/${page.revocationEpoch}/assets`;

  return {
    resolve(src: string): string | null {
      if (src.startsWith("asset://")) {
        const id = src.slice("asset://".length).trim();
        const found = byId.get(id);
        return found ? `${basePath}/${found.id}` : null;
      }
      const cleaned = src.replace(/^\.?\//, "").replace(/^assets\//, "");
      const foundByName = byName.get(cleaned);
      if (foundByName) {
        return `${basePath}/${foundByName.id}`;
      }
      const foundById = byId.get(cleaned);
      return foundById ? `${basePath}/${foundById.id}` : null;
    }
  };
}

function compileIsolatedDocument(
  page: PageRecord,
  assets: AssetRecord[],
  mode: "unlisted" | "private",
  declineUrl: string
): string {
  const resolver = buildAssetResolver(page, assets, mode);
  const safeHtml = sanitizeHtml(page.html, resolver);
  const safeCss = sanitizeCss(page.css, { scope: ".pa-user" });
  const safeTitle = escapeHtml(page.title);
  const safeDeclineUrl = escapeHtml(declineUrl);
  const expiresIso = new Date(page.expiresAt).toISOString().slice(0, 10);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex, nofollow">
  <title>${safeTitle} — Pages Arcana</title>
  <style>
${CURATED_COMPONENT_STYLES}
  </style>
  ${safeCss.css ? `<style>\n${safeCss.css}\n  </style>` : ""}
</head>
<body>
  <div class="pa-user-frame"><div class="pa-user"><div class="pa-root">
${safeHtml.html}
  </div></div></div>
  <div class="pa-shell-foot">
    <footer class="pa-footer">
      <div class="pa-notice" role="note" aria-label="No-Privacy and Analytics Notice">
        <p><strong>No privacy / confidentiality (EN):</strong> Using Pages Arcana implies complete absence of privacy. Visits are tracked (including via Google Analytics / Google services, which may share data with third parties) and hosted content may be processed by the platform &mdash; including unlisted link-shared pages and pages shared with Arcanada ecosystem contacts. Demonstration platform only; if this does not suit you, do not use the service and delete your materials.</p>
        <p lang="ru"><strong>Без приватности и конфиденциальности (RU):</strong> Использование Pages Arcana означает полное отсутствие приватности. Посещения учитываются (включая Google Analytics / сервисы Google, которые могут передавать данные третьим лицам), а контент может обрабатываться платформой &mdash; включая страницы по ссылке и для контактов экосистемы Arcanada. Только демонстрационная платформа; при несогласии не используйте сервис и удалите материалы.</p>
        <a class="pa-decline-link" href="${safeDeclineUrl}" rel="noopener noreferrer">Decline and leave / Отказаться и уйти</a>
      </div>
      <div class="pa-footer-meta">
        <span>Rendered by Pages Arcana (isolated, zero user JavaScript)</span>
        <span>Visibility: ${mode} &middot; Rev ${page.revision} &middot; Expires ${expiresIso}</span>
      </div>
    </footer>
  </div>
</body>
</html>`;
}

export function createRendererApp(deps: RendererAppDependencies): FastifyInstance {
  const { config, store, verifier, metrics, cache } = deps;
  const analytics: AnalyticsTracker = deps.analytics ?? new Ga4MeasurementProtocolTracker(config, metrics);
  const entitlementResolver = new EntitlementResolver(config);
  const rendererOrigin = new URL(config.rendererOrigin).origin;
  const declineUrl = `${config.apiOrigin.replace(/\/+$/, "")}/decline`;

  const app = Fastify({ logger: deps.logger ?? false });
  quietNotFound(app);

  // Strip incoming Cookie header on every request so identity/admin cookies can never influence rendering.
  app.addHook("onRequest", async (request) => {
    delete request.headers.cookie;
  });

  // Strict isolated-renderer security headers on EVERY response.
  // Never emit Set-Cookie on this origin.
  // sandbox: no allow-scripts/allow-same-origin/allow-forms; allow-popups lets the sanitizer's
  // target="_blank" links open on a user click (a bare sandbox silently blocked every link).
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.removeHeader("set-cookie");
    reply.header(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src ${rendererOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; sandbox allow-popups allow-popups-to-escape-sandbox`
    );
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    reply.header("X-Robots-Tag", "noindex, nofollow");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header(
      "Permissions-Policy",
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()"
    );
    return payload;
  });

  app.setErrorHandler((err, _request, reply) => {
    reply.header("Cache-Control", "no-store");
    if (err instanceof AuthError) {
      metrics.inc(err.statusCode === 401 ? "auth_denied_401" : "auth_denied_403");
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    return reply.code(500).send({ error: "RENDERER_ERROR", message: "Unexpected renderer error" });
  });

  app.get("/health", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    return {
      status: "ok",
      service: SERVICE_NAME,
      role: "renderer",
      version: SERVICE_VERSION,
      commit: BUILD_COMMIT,
      origin: rendererOrigin,
      cacheEntries: cache.size()
    };
  });

  app.get("/ready", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    return {
      status: "ready",
      service: SERVICE_NAME,
      role: "renderer",
      version: SERVICE_VERSION,
      commit: BUILD_COMMIT,
      origin: rendererOrigin,
      ga4MeasurementProtocolConfigured: analytics.isConfigured()
    };
  });

  // Strict crawler block on isolated renderer origin
  app.get("/robots.txt", async (_req, reply) => {
    reply.header("Cache-Control", "public, max-age=300");
    reply.type("text/plain; charset=utf-8");
    return "User-agent: *\nDisallow: /\n";
  });

  // Direct decline redirect on renderer origin as well
  app.get("/decline", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
    return reply.code(302).redirect(config.declineRedirectUrl);
  });

  // Canonical unlisted shared page view: GET /:shortCode (8-char base62)
  app.get<{ Params: { shortCode: string } }>("/:shortCode", async (request, reply) => {
    const start = performance.now();
    const { shortCode } = request.params;
    if (!SHORT_CODE_REGEX.test(shortCode)) {
      metrics.inc("render_not_found_or_revoked");
      reply.header("Cache-Control", "no-store");
      reply.type("text/plain; charset=utf-8");
      return reply.code(404).send("Page not found, revoked, or expired.");
    }

    const page = store.getActivePageByShortCode(shortCode);
    if (!page) {
      metrics.inc("render_not_found_or_revoked");
      reply.header("Cache-Control", "no-store");
      reply.type("text/plain; charset=utf-8");
      return reply.code(404).send("Page not found, revoked, or expired.");
    }

    const cacheKey = cache.makeKey(page.id, page.revocationEpoch, page.revision, "unlisted");
    let cached = cache.get(cacheKey);
    if (cached) {
      metrics.inc("render_cache_hits");
    } else {
      metrics.inc("render_cache_misses");
      const assets = store.listAssetsForPage(page.id);
      const html = compileIsolatedDocument(page, assets, "unlisted", declineUrl);
      const etag = `"${crypto.createHash("sha256").update(html).digest("hex").slice(0, 24)}"`;
      cached = {
        pageId: page.id,
        revocationEpoch: page.revocationEpoch,
        revision: page.revision,
        etag,
        html,
        createdAt: Date.now()
      };
      cache.set(cacheKey, cached);
    }

    metrics.observeRenderLatency(performance.now() - start);
    const clientHint = `${request.headers["x-forwarded-for"] ?? request.ip ?? ""}|${request.headers["user-agent"] ?? ""}`;
    void analytics.trackPageView({
      pageLocation: `${rendererOrigin}/${page.shortCode}`,
      pageTitle: page.title,
      visibility: "unlisted",
      clientHint
    });
    reply.header("ETag", cached.etag);
    reply.header("X-Pages-Revocation-Epoch", String(page.revocationEpoch));
    reply.header("X-Cache-Tag", `page:${page.id}:epoch:${page.revocationEpoch}`);
    reply.header("Cache-Control", "public, max-age=30, must-revalidate");
    reply.type("text/html; charset=utf-8");
    return cached.html;
  });

  // Canonical revocation-bound media route for unlisted shared pages: GET /a/:shortCode/:epoch/:assetId
  app.get<{ Params: { shortCode: string; epoch: string; assetId: string } }>(
    "/a/:shortCode/:epoch/:assetId",
    async (request, reply) => {
      const page = store.getActivePageByShortCode(request.params.shortCode);
      const requestedEpoch = Number(request.params.epoch);
      if (!page || !Number.isInteger(requestedEpoch) || requestedEpoch !== page.revocationEpoch) {
        metrics.inc("media_revoked_or_not_found");
        reply.header("Cache-Control", "no-store");
        return reply.code(404).send("Asset not found or revoked.");
      }

      const asset = store.getAssetById(request.params.assetId);
      if (!asset || asset.pageId !== page.id) {
        metrics.inc("media_revoked_or_not_found");
        reply.header("Cache-Control", "no-store");
        return reply.code(404).send("Asset not found.");
      }

      const blob = store.readAssetBlob(asset);
      if (!blob) {
        reply.header("Cache-Control", "no-store");
        return reply.code(404).send("Asset payload unavailable.");
      }

      reply.header("Content-Type", asset.mimeType);
      reply.header("Content-Disposition", `inline; filename="${asset.filename}"`);
      reply.header("ETag", `"${asset.sha256.slice(0, 24)}"`);
      reply.header("X-Pages-Revocation-Epoch", String(page.revocationEpoch));
      reply.header("X-Cache-Tag", `page:${page.id}:epoch:${page.revocationEpoch}`);
      reply.header("Cache-Control", "public, max-age=30, must-revalidate");
      return reply.send(blob);
    }
  );

  // Backward-compatibility redirect for legacy unlisted share links: GET /v/:shareToken -> 301 /:shortCode
  app.get<{ Params: { shareToken: string } }>("/v/:shareToken", async (request, reply) => {
    const page = store.getActivePageByShareToken(request.params.shareToken);
    if (!page || !page.shortCode) {
      metrics.inc("render_not_found_or_revoked");
      reply.header("Cache-Control", "no-store");
      reply.type("text/plain; charset=utf-8");
      return reply.code(404).send("Page not found, revoked, or expired.");
    }
    reply.header("Cache-Control", "no-store");
    return reply.code(301).redirect(`${rendererOrigin}/${page.shortCode}`);
  });

  // Backward-compatibility redirect for legacy unlisted media links:
  // GET /v/:shareToken/e/:epoch/assets/:assetId -> 301 /a/:shortCode/:epoch/:assetId
  app.get<{ Params: { shareToken: string; epoch: string; assetId: string } }>(
    "/v/:shareToken/e/:epoch/assets/:assetId",
    async (request, reply) => {
      const page = store.getActivePageByShareToken(request.params.shareToken);
      const requestedEpoch = Number(request.params.epoch);
      if (
        !page ||
        !page.shortCode ||
        !Number.isInteger(requestedEpoch) ||
        requestedEpoch !== page.revocationEpoch
      ) {
        metrics.inc("media_revoked_or_not_found");
        reply.header("Cache-Control", "no-store");
        return reply.code(404).send("Asset not found or revoked.");
      }

      const asset = store.getAssetById(request.params.assetId);
      if (!asset || asset.pageId !== page.id) {
        metrics.inc("media_revoked_or_not_found");
        reply.header("Cache-Control", "no-store");
        return reply.code(404).send("Asset not found.");
      }

      reply.header("Cache-Control", "no-store");
      return reply
        .code(301)
        .redirect(`${rendererOrigin}/a/${page.shortCode}/${page.revocationEpoch}/${asset.id}`);
    }
  );

  // Owner-only private preview (never publicly cached)
  app.get<{ Params: { pageId: string } }>("/p/:pageId", async (request, reply) => {
    const start = performance.now();
    const principal = await verifier.verifyAuthorizationHeader(request.headers.authorization);
    entitlementResolver.requireScope(principal, "pages:read");

    const page = store.getPageById(request.params.pageId);
    if (!page || page.status === "deleted" || page.expiresAt <= Date.now()) {
      reply.header("Cache-Control", "private, no-store, max-age=0");
      return reply.code(404).send("Page not found or expired.");
    }
    if (page.ownerSub !== principal.sub) {
      reply.header("Cache-Control", "private, no-store, max-age=0");
      return reply.code(403).send("Private preview is restricted to the page owner.");
    }

    const assets = store.listAssetsForPage(page.id);
    const html = compileIsolatedDocument(page, assets, "private", declineUrl);
    metrics.observeRenderLatency(performance.now() - start);
    const clientHint = `${request.headers["x-forwarded-for"] ?? request.ip ?? ""}|${request.headers["user-agent"] ?? ""}`;
    void analytics.trackPageView({
      pageLocation: `${rendererOrigin}/p/${page.id}`,
      pageTitle: page.title,
      visibility: "private",
      clientHint
    });
    reply.header("Cache-Control", "private, no-store, max-age=0, must-revalidate");
    reply.header("Vary", "Authorization");
    reply.type("text/html; charset=utf-8");
    return html;
  });

  // Owner-only private media route
  app.get<{ Params: { pageId: string; epoch: string; assetId: string } }>(
    "/p/:pageId/e/:epoch/assets/:assetId",
    async (request, reply) => {
      const principal = await verifier.verifyAuthorizationHeader(request.headers.authorization);
      entitlementResolver.requireScope(principal, "pages:read");

      const page = store.getPageById(request.params.pageId);
      const requestedEpoch = Number(request.params.epoch);
      if (
        !page ||
        page.status === "deleted" ||
        page.expiresAt <= Date.now() ||
        requestedEpoch !== page.revocationEpoch
      ) {
        reply.header("Cache-Control", "private, no-store, max-age=0");
        return reply.code(404).send("Asset not found or revoked.");
      }
      if (page.ownerSub !== principal.sub) {
        reply.header("Cache-Control", "private, no-store, max-age=0");
        return reply.code(403).send("Forbidden.");
      }

      const asset = store.getAssetById(request.params.assetId);
      if (!asset || asset.pageId !== page.id) {
        reply.header("Cache-Control", "private, no-store, max-age=0");
        return reply.code(404).send("Asset not found.");
      }
      const blob = store.readAssetBlob(asset);
      if (!blob) {
        reply.header("Cache-Control", "private, no-store, max-age=0");
        return reply.code(404).send("Asset payload unavailable.");
      }

      reply.header("Content-Type", asset.mimeType);
      reply.header("Cache-Control", "private, no-store, max-age=0, must-revalidate");
      reply.header("Vary", "Authorization");
      return reply.send(blob);
    }
  );

  return app;
}
