import crypto from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import type { AppConfig } from "../config.js";
import { AuthArcanaVerifier } from "../auth/verifier.js";
import { EntitlementResolver } from "../auth/entitlement.js";
import { AuthError } from "../auth/types.js";
import { PagesStore, type AssetRecord, type PageRecord } from "../storage/sqlite-store.js";
import { PilotMetrics } from "../storage/metrics.js";
import { CURATED_COMPONENT_STYLES, escapeHtml } from "../sanitizer/components.js";
import { sanitizeCss } from "../sanitizer/css-sanitizer.js";
import { sanitizeHtml } from "../sanitizer/html-sanitizer.js";
import { RenderCache } from "./cache.js";
import { BUILD_COMMIT, SERVICE_NAME, SERVICE_VERSION } from "../version.js";

export interface RendererAppDependencies {
  config: AppConfig;
  store: PagesStore;
  verifier: AuthArcanaVerifier;
  metrics: PilotMetrics;
  cache: RenderCache;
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
    mode === "unlisted" && page.shareToken
      ? `/v/${page.shareToken}/e/${page.revocationEpoch}/assets`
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
  mode: "unlisted" | "private"
): string {
  const resolver = buildAssetResolver(page, assets, mode);
  const safeHtml = sanitizeHtml(page.html, resolver);
  const safeCss = sanitizeCss(page.css);
  const safeTitle = escapeHtml(page.title);
  const expiresIso = new Date(page.expiresAt).toISOString().slice(0, 10);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${safeTitle} — Pages Arcana</title>
  <style>
${CURATED_COMPONENT_STYLES}
  </style>
  ${safeCss.css ? `<style>\n${safeCss.css}\n  </style>` : ""}
</head>
<body>
  <div class="pa-root">
${safeHtml.html}
    <footer class="pa-footer">
      <span>Rendered by Pages Arcana (isolated, zero user JavaScript)</span>
      <span>Visibility: ${mode} &middot; Rev ${page.revision} &middot; Expires ${expiresIso}</span>
    </footer>
  </div>
</body>
</html>`;
}

export function createRendererApp(deps: RendererAppDependencies): FastifyInstance {
  const { config, store, verifier, metrics, cache } = deps;
  const entitlementResolver = new EntitlementResolver(config);
  const rendererOrigin = new URL(config.rendererOrigin).origin;

  const app = Fastify({ logger: false });

  // Strip incoming Cookie header on every request so identity/admin cookies can never influence rendering.
  app.addHook("onRequest", async (request) => {
    delete request.headers.cookie;
  });

  // Strict isolated-renderer security headers on EVERY response.
  // Never emit Set-Cookie on this origin.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.removeHeader("set-cookie");
    reply.header(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src ${rendererOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; sandbox`
    );
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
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
      origin: rendererOrigin
    };
  });

  // Unlisted shared page view
  app.get<{ Params: { shareToken: string } }>("/v/:shareToken", async (request, reply) => {
    const start = performance.now();
    const page = store.getActivePageByShareToken(request.params.shareToken);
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
      const html = compileIsolatedDocument(page, assets, "unlisted");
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
    reply.header("ETag", cached.etag);
    reply.header("X-Pages-Revocation-Epoch", String(page.revocationEpoch));
    reply.header("X-Cache-Tag", `page:${page.id}:epoch:${page.revocationEpoch}`);
    reply.header("Cache-Control", "public, max-age=30, must-revalidate");
    reply.type("text/html; charset=utf-8");
    return cached.html;
  });

  // Revocation-bound media route for unlisted shared pages
  app.get<{ Params: { shareToken: string; epoch: string; assetId: string } }>(
    "/v/:shareToken/e/:epoch/assets/:assetId",
    async (request, reply) => {
      const page = store.getActivePageByShareToken(request.params.shareToken);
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
    const html = compileIsolatedDocument(page, assets, "private");
    metrics.observeRenderLatency(performance.now() - start);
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
