import crypto from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyServerOptions } from "fastify";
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
import {
  CURATED_COMPONENT_STYLES,
  FRAME_THEME_SCRIPT,
  FRAME_THEME_SCRIPT_CSP_HASH,
  PLATFORM_THEME_SCRIPT,
  PLATFORM_THEME_SCRIPT_CSP_HASH,
  PRINT_LINK_STYLES,
  THEME_SWITCHER_STYLES,
  escapeHtml
} from "../sanitizer/components.js";
import { sanitizeCss } from "../sanitizer/css-sanitizer.js";
import { sanitizeHtml } from "../sanitizer/html-sanitizer.js";
import { RenderCache } from "./cache.js";
import { renderShell, SANDBOX_TOKENS, SHELL_CSP } from "./shell.js";
import { isBotUserAgent } from "../analytics/bot-user-agent.js";
import { extractMetaDescription, getDefaultOgImagePng } from "../sanitizer/og-image.js";
import { BUILD_COMMIT, SERVICE_NAME, SERVICE_VERSION } from "../version.js";

export interface RendererAppDependencies {
  config: AppConfig;
  store: PagesStore;
  verifier: AuthArcanaVerifier;
  metrics: PilotMetrics;
  cache: RenderCache;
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

interface PlatformFooterOptions {
  projectHomeUrl: string;
  ecosystemUrl: string;
  customText?: string | null;
  customUrl?: string | null;
}

function renderPlatformFooter(opts: PlatformFooterOptions): string {
  const customText = opts.customText?.trim();
  if (customText) {
    const safeText = escapeHtml(customText);
    const safeUrl = opts.customUrl && /^https:\/\//i.test(opts.customUrl) ? escapeHtml(opts.customUrl) : null;
    const inner = safeUrl
      ? `<a href="${safeUrl}" rel="noopener noreferrer nofollow" target="_blank">${safeText}</a>`
      : `<span>${safeText}</span>`;
    return `  <footer class="pa-platform-footer" role="contentinfo"><div class="pa-platform-footer-inner">${inner}</div></footer>`;
  }
  const safeHome = escapeHtml(opts.projectHomeUrl);
  const safeEco = escapeHtml(opts.ecosystemUrl);
  return `  <footer class="pa-platform-footer" role="contentinfo"><div class="pa-platform-footer-inner"><a href="${safeHome}" rel="noopener noreferrer" target="_blank">Pages Arcana</a><span class="pa-platform-footer-sep" aria-hidden="true">·</span><span>A project of the <a href="${safeEco}" rel="noopener noreferrer" target="_blank">Arcanada Laboratory (LAST)</a></span></div></footer>`;
}

function renderTitleTag(page: PageRecord): string {
  return `<title>${escapeHtml(page.title)} — Pages Arcana</title>`;
}

/** Title, description and preview tags of a shared page. */
function renderSharedHeadTags(
  page: PageRecord,
  shortCode: string,
  assets: AssetRecord[],
  safeHtml: string,
  rendererOrigin: string
): string {
  const safeTitle = escapeHtml(page.title);
  const safeDesc = escapeHtml(extractMetaDescription(safeHtml, page.title));
  const originClean = rendererOrigin.replace(/\/+$/, "");
  const pageUrl = escapeHtml(`${originClean}/${shortCode}`);
  const firstAsset = assets[0];
  const ogImgUrl = firstAsset
    ? escapeHtml(`${originClean}/a/${shortCode}/${page.revocationEpoch}/${firstAsset.id}`)
    : escapeHtml(`${originClean}/og-default.png`);
  const ogImgW = firstAsset ? firstAsset.width : 1200;
  const ogImgH = firstAsset ? firstAsset.height : 630;
  const ogImgMime = firstAsset ? firstAsset.mimeType : "image/png";
  return `${renderTitleTag(page)}
  <meta name="description" content="${safeDesc}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Pages Arcana">
  <meta property="og:title" content="${safeTitle}">
  <meta property="og:description" content="${safeDesc}">
  <meta property="og:url" content="${pageUrl}">
  <meta property="og:image" content="${ogImgUrl}">
  <meta property="og:image:type" content="${ogImgMime}">
  <meta property="og:image:width" content="${ogImgW}">
  <meta property="og:image:height" content="${ogImgH}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${safeTitle}">
  <meta name="twitter:description" content="${safeDesc}">
  <meta name="twitter:image" content="${ogImgUrl}">`;
}

/** The author's document. `framePath` is set for a shared page, which is shown inside the viewer shell. */
function renderIsolatedDocument(opts: {
  headTags: string;
  safeHtml: string;
  css: string;
  footer: PlatformFooterOptions;
  framePath: string | null;
}): string {
  const safeCss = sanitizeCss(opts.css, { scope: ".pa-user" });
  const footerHtml = renderPlatformFooter(opts.footer);
  const themeStyles = opts.framePath ? `${THEME_SWITCHER_STYLES}\n${PRINT_LINK_STYLES}` : THEME_SWITCHER_STYLES;
  const themeScript = opts.framePath ? FRAME_THEME_SCRIPT : PLATFORM_THEME_SCRIPT;
  const printLink = opts.framePath
    ? `
    <a class="pa-print-link" href="${opts.framePath}" target="_blank" rel="noopener noreferrer" title="Open the page on its own to print it">Print</a>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta name="robots" content="noindex, nofollow">
  ${opts.headTags}
  <style>
${CURATED_COMPONENT_STYLES}
  </style>
  ${safeCss.css ? `<style>\n${safeCss.css}\n  </style>` : ""}
  <style>
${themeStyles}
  </style>
</head>
<body>
  <input class="pa-theme-input" type="radio" name="pa-theme" id="pa-theme-light" checked>
  <input class="pa-theme-input" type="radio" name="pa-theme" id="pa-theme-dark">
  <script>${themeScript}</script>
  <nav class="pa-theme-bar" aria-label="${opts.framePath ? "Page controls" : "Color theme"}">${printLink}
    <div class="pa-theme-switch" role="radiogroup" aria-label="Color theme">
      <label class="pa-theme-opt pa-theme-opt-light" for="pa-theme-light" title="Light theme">Light</label>
      <label class="pa-theme-opt pa-theme-opt-dark" for="pa-theme-dark" title="Dark theme">Dark</label>
    </div>
  </nav>
  <div class="pa-user-frame"><div class="pa-user"><div class="pa-root">
${opts.safeHtml}
  </div></div></div>
${footerHtml}
</body>
</html>`;
}

/** Both documents of a shared page: the viewer shell at /<code> and the author's page at /<code>?frame=1. */
function compileSharedPage(
  page: PageRecord,
  shortCode: string,
  assets: AssetRecord[],
  footer: PlatformFooterOptions,
  rendererOrigin: string
): { shell: string; frame: string } {
  const safeHtml = sanitizeHtml(page.html, buildAssetResolver(page, assets, "unlisted"), `/${shortCode}`).html;
  const headTags = renderSharedHeadTags(page, shortCode, assets, safeHtml, rendererOrigin);
  const framePath = `/${shortCode}?frame=1`;
  return {
    shell: renderShell({
      safeTitle: escapeHtml(page.title),
      headTags,
      framePath,
      frameUrl: escapeHtml(`${rendererOrigin}${framePath}`)
    }),
    frame: renderIsolatedDocument({ headTags, safeHtml, css: page.css, footer, framePath })
  };
}

export function createRendererApp(deps: RendererAppDependencies): FastifyInstance {
  const { config, store, verifier, metrics, cache } = deps;
  const entitlementResolver = new EntitlementResolver(config);
  const rendererOrigin = new URL(config.rendererOrigin).origin;
  const resolveFooterOptions = (ownerSub: string): PlatformFooterOptions => {
    const customAllowed = entitlementResolver.hasCustomFooter(ownerSub);
    const settings = customAllowed ? store.getAccountSettings(ownerSub) : null;
    return {
      projectHomeUrl: config.projectHomeUrl,
      ecosystemUrl: config.ecosystemUrl,
      customText: settings?.customFooterText ?? null,
      customUrl: settings?.customFooterUrl ?? null
    };
  };

  const app = Fastify({ logger: deps.logger ?? false });
  quietNotFound(app);

  // Strip incoming Cookie header on every request so identity/admin cookies can never influence rendering.
  app.addHook("onRequest", async (request) => {
    delete request.headers.cookie;
  });

  // Strict isolated-renderer security headers on EVERY response.
  // Never emit Set-Cookie on this origin.
  // sandbox: opaque-origin (no allow-same-origin, no allow-forms); allow-scripts is strictly
  // pinned by SHA-256 hash to the single platform theme toggle script (zero user JS);
  // allow-popups lets the sanitizer's target="_blank" links open on a user click.
  const isolatedCsp = (scriptHash: string, frameAncestors: "'none'" | "'self'"): string =>
    `default-src 'none'; script-src '${scriptHash}'; style-src 'unsafe-inline'; img-src ${rendererOrigin}; base-uri 'none'; form-action 'none'; frame-ancestors ${frameAncestors}; object-src 'none'; sandbox ${SANDBOX_TOKENS}`;
  const defaultCsp = isolatedCsp(PLATFORM_THEME_SCRIPT_CSP_HASH, "'none'");
  const frameCsp = isolatedCsp(FRAME_THEME_SCRIPT_CSP_HASH, "'self'");

  // The two documents of a shared page are the only exceptions, and only when the route answers 200 with one of them.
  const sharedDocument = new WeakMap<FastifyRequest, "shell" | "frame">();

  app.addHook("onSend", async (request, reply, payload) => {
    const kind = reply.statusCode === 200 ? sharedDocument.get(request) : undefined;
    reply.removeHeader("set-cookie");
    reply.header("Content-Security-Policy", kind === "shell" ? SHELL_CSP : kind === "frame" ? frameCsp : defaultCsp);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", kind === "frame" ? "SAMEORIGIN" : "DENY");
    reply.header("X-Robots-Tag", "noindex, nofollow");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    if (!reply.getHeader("cross-origin-resource-policy")) {
      reply.header("Cross-Origin-Resource-Policy", "same-origin");
    }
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

  // Default Open Graph preview image for pages without uploaded raster assets (PA-22)
  app.get("/og-default.png", async (_req, reply) => {
    reply.header("Cross-Origin-Resource-Policy", "cross-origin");
    reply.header("Cache-Control", "public, max-age=86400");
    reply.type("image/png");
    return reply.send(getDefaultOgImagePng());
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

  // Canonical unlisted shared page view: GET /:shortCode (8-char base62) is the viewer shell,
  // GET /:shortCode?frame=1 the author's document inside it.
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

    // Only these two spellings are documents. Any other query goes to the shared address, so there is no third
    // address that an edge cache could keep after a revocation.
    const kind = request.url === `/${shortCode}` ? "shell" : request.url === `/${shortCode}?frame=1` ? "frame" : null;
    if (!kind) {
      reply.header("Cache-Control", "no-store");
      return reply.code(302).redirect(`/${shortCode}`);
    }

    const cacheKey = cache.makeKey(page.id, page.revocationEpoch, page.revision, kind);
    let cached = cache.get(cacheKey);
    if (cached) {
      metrics.inc("render_cache_hits");
    } else {
      metrics.inc("render_cache_misses");
      const assets = store.listAssetsForPage(page.id);
      const documents = compileSharedPage(page, shortCode, assets, resolveFooterOptions(page.ownerSub), rendererOrigin);
      const entry = (html: string) => ({
        pageId: page.id,
        revocationEpoch: page.revocationEpoch,
        revision: page.revision,
        etag: `"${crypto.createHash("sha256").update(html).digest("hex").slice(0, 24)}"`,
        html,
        createdAt: Date.now()
      });
      for (const name of ["shell", "frame"] as const) {
        cache.set(cache.makeKey(page.id, page.revocationEpoch, page.revision, name), entry(documents[name]));
      }
      cached = entry(documents[kind]);
    }

    metrics.observeRenderLatency(performance.now() - start);
    const userAgent = typeof request.headers["user-agent"] === "string" ? request.headers["user-agent"] : "";
    // First-party counter only: the link is a secret and there is no consent signal here,
    // so page views are never reported to a third party. The shell is the visit; its frame is not counted again.
    if (kind === "shell" && !isBotUserAgent(userAgent)) {
      store.incrementViewCount(page.id);
    }
    reply.header("ETag", cached.etag);
    reply.header("X-Pages-Revocation-Epoch", String(page.revocationEpoch));
    reply.header("X-Cache-Tag", `page:${page.id}:epoch:${page.revocationEpoch}`);
    reply.header("Cache-Control", "public, max-age=30, must-revalidate");
    reply.type("text/html; charset=utf-8");
    sharedDocument.set(request, kind);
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
      reply.header("Cross-Origin-Resource-Policy", "cross-origin");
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
    if (!page || page.status === "deleted" || (!page.permanent && page.expiresAt !== null && page.expiresAt <= Date.now())) {
      reply.header("Cache-Control", "private, no-store, max-age=0");
      return reply.code(404).send("Page not found or expired.");
    }
    if (page.ownerSub !== principal.sub) {
      reply.header("Cache-Control", "private, no-store, max-age=0");
      return reply.code(403).send("Private preview is restricted to the page owner.");
    }

    const assets = store.listAssetsForPage(page.id);
    const html = renderIsolatedDocument({
      headTags: renderTitleTag(page),
      safeHtml: sanitizeHtml(page.html, buildAssetResolver(page, assets, "private")).html,
      css: page.css,
      footer: resolveFooterOptions(page.ownerSub),
      framePath: null
    });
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
        (!page.permanent && page.expiresAt !== null && page.expiresAt <= Date.now()) ||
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
