import { readFileSync } from "node:fs";
import { z } from "zod";

const ConfigSchema = z.object({
  apiHost: z.string().default("127.0.0.1"),
  apiPort: z.coerce.number().int().min(1).max(65535).default(3810),
  rendererHost: z.string().default("127.0.0.1"),
  rendererPort: z.coerce.number().int().min(1).max(65535).default(3811),
  apiOrigin: z.string().url().default("http://127.0.0.1:3810"),
  rendererOrigin: z.string().url().default("http://127.0.0.1:3811"),
  dataDir: z.string().default("./data"),

  // Auth Arcana integration
  authIssuer: z.string().url().default("https://auth.arcanada.ai"),
  authJwksUri: z.string().url().default("https://auth.arcanada.ai/.well-known/jwks.json"),
  authAudience: z.string().min(1).default("pages-arcana"),
  authIntrospectionUrl: z.string().optional().default(""),
  authIntrospectionClientId: z.string().optional().default(""),
  authIntrospectionClientSecret: z.string().optional().default(""),

  // Feature gate: external public uploads disabled by default until PA-07/PA-08 admission
  publicBetaUploadsEnabled: z.boolean().default(false),
  pilotAllowedSubjects: z.array(z.string()).default([]),
  // PA-19/PA-20/PA-18: internal permanent retention, paid permanent storage, and paid custom footer entitlements
  permanentRetentionSubjects: z.array(z.string()).default([]),
  paidPermanentStorageSubjects: z.array(z.string()).default([]),
  paidCustomFooterSubjects: z.array(z.string()).default([]),
  paidExtendedLimitsSubjects: z.array(z.string()).default([]),
  projectHomeUrl: z.string().url().default("https://arcanada.page/"),
  ecosystemUrl: z.string().url().default("https://arcanada.ai/"),

  // Pilot default quotas (defaults to validate, not measured capacity)
  maxHtmlBytes: z.coerce.number().int().positive().default(131072), // 128 KiB (free external default)
  maxHtmlBytesExtended: z.coerce.number().int().positive().default(2 * 1024 * 1024), // 2 MiB (Arcanada internal & paid tiers)
  maxCssBytes: z.coerce.number().int().positive().default(65536), // 64 KiB
  maxAssetsPerPage: z.coerce.number().int().positive().default(8),
  maxAssetsTotalBytes: z.coerce.number().int().positive().default(2097152), // 2 MiB
  maxActivePagesPerAccount: z.coerce.number().int().positive().default(20), // free external default
  maxActivePagesExtended: z.coerce.number().int().positive().default(500), // Arcanada internal & paid tiers
  defaultTtlDays: z.coerce.number().int().min(1).max(30).default(7),
  maxTtlDays: z.coerce.number().int().min(1).max(365).default(30),
  // PA-SEC-05: bounded storage. Bytes an account may write (page content + images) per rolling window,
  // a hard cap on everything stored, and how long an expired page stays recoverable before it is purged.
  maxWriteBytesPerAccountPerWindow: z.coerce.number().int().positive().default(64 * 1024 * 1024),
  writeBudgetWindowHours: z.coerce.number().int().min(1).max(720).default(24),
  maxTotalStoredBytes: z.coerce.number().int().positive().default(1024 * 1024 * 1024),
  storageAlertRatio: z.coerce.number().min(0.1).max(1).default(0.8),
  expiredPageGraceDays: z.coerce.number().int().min(0).max(90).default(7),
  sweepIntervalMinutes: z.coerce.number().int().min(1).max(1440).default(60),

  // Abuse rate limits (per account per 60s window)
  rateLimitWritesPerMin: z.coerce.number().int().positive().default(30),
  rateLimitUploadsPerMin: z.coerce.number().int().positive().default(30),
  // PA-SEC-07: per client address (all /api routes) and failed authentications per client address
  rateLimitPerIpPerMin: z.coerce.number().int().positive().default(600),
  rateLimitAuthFailuresPerIpPerMin: z.coerce.number().int().positive().default(60),
  // PA-SEC-07: edge purge pacing (Cloudflare: 100 URLs per call; 1,200 API calls per 5 min per token)
  purgeMinIntervalMs: z.coerce.number().int().min(0).default(2000),
  purgeWaitMs: z.coerce.number().int().min(0).default(6000),
  // PA-SEC-12: structured logs
  logLevel: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // Optional edge/CDN cache purge webhook on revocation
  cachePurgeHookUrl: z.string().optional().default(""),
  cachePurgeHookAuthToken: z.string().optional().default(""),

  // Render cache settings
  renderCacheMaxEntries: z.coerce.number().int().positive().default(500),

  // Landing-page analytics (GA4, only after consent), Search Console, and Decline redirect
  ga4MeasurementId: z
    .string()
    .trim()
    .regex(/^$|^G-[A-Z0-9]{6,20}$/i, "GA4_MEASUREMENT_ID must match G-XXXXXXXXXX")
    .default(""),
  gscVerificationToken: z.string().trim().default(""),
  declineRedirectUrl: z.string().url().default("https://arcanada.ai")
});

export type AppConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawPilot = [
    ...(env.PILOT_ALLOWED_SUBJECTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    ...readPilotSubjectsFile(env.PILOT_ALLOWED_SUBJECTS_FILE)
  ];

  const parseCsv = (raw: string | undefined): string[] =>
    (raw ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const rawPermanentRetention = Array.from(
    new Set([...rawPilot, ...parseCsv(env.PERMANENT_RETENTION_SUBJECTS)])
  );
  const rawPaidPermanent = parseCsv(env.PAID_PERMANENT_STORAGE_SUBJECTS);
  const rawPaidCustomFooter = parseCsv(env.PAID_CUSTOM_FOOTER_SUBJECTS);
  const rawPaidExtendedLimits = parseCsv(env.PAID_EXTENDED_LIMITS_SUBJECTS);

  const parsed = ConfigSchema.parse({
    apiHost: env.API_HOST,
    apiPort: env.API_PORT,
    rendererHost: env.RENDERER_HOST,
    rendererPort: env.RENDERER_PORT,
    apiOrigin: env.API_ORIGIN,
    rendererOrigin: env.RENDERER_ORIGIN,
    dataDir: env.DATA_DIR,
    authIssuer: env.AUTH_ISSUER,
    authJwksUri: env.AUTH_JWKS_URI,
    authAudience: env.AUTH_AUDIENCE,
    authIntrospectionUrl: env.AUTH_INTROSPECTION_URL,
    authIntrospectionClientId: env.AUTH_INTROSPECTION_CLIENT_ID,
    authIntrospectionClientSecret: env.AUTH_INTROSPECTION_CLIENT_SECRET,
    publicBetaUploadsEnabled: env.PUBLIC_BETA_UPLOADS_ENABLED === "true",
    pilotAllowedSubjects: rawPilot,
    permanentRetentionSubjects: rawPermanentRetention,
    paidPermanentStorageSubjects: rawPaidPermanent,
    paidCustomFooterSubjects: rawPaidCustomFooter,
    paidExtendedLimitsSubjects: rawPaidExtendedLimits,
    projectHomeUrl: env.PROJECT_HOME_URL,
    ecosystemUrl: env.ECOSYSTEM_URL,
    maxHtmlBytes: env.MAX_HTML_BYTES,
    maxHtmlBytesExtended: env.MAX_HTML_BYTES_EXTENDED,
    maxCssBytes: env.MAX_CSS_BYTES,
    maxAssetsPerPage: env.MAX_ASSETS_PER_PAGE,
    maxAssetsTotalBytes: env.MAX_ASSETS_TOTAL_BYTES,
    maxActivePagesPerAccount: env.MAX_ACTIVE_PAGES_PER_ACCOUNT,
    maxActivePagesExtended: env.MAX_ACTIVE_PAGES_EXTENDED,
    defaultTtlDays: env.DEFAULT_TTL_DAYS,
    maxTtlDays: env.MAX_TTL_DAYS,
    maxWriteBytesPerAccountPerWindow: env.MAX_WRITE_BYTES_PER_ACCOUNT_PER_WINDOW,
    writeBudgetWindowHours: env.WRITE_BUDGET_WINDOW_HOURS,
    maxTotalStoredBytes: env.MAX_TOTAL_STORED_BYTES,
    storageAlertRatio: env.STORAGE_ALERT_RATIO,
    expiredPageGraceDays: env.EXPIRED_PAGE_GRACE_DAYS,
    sweepIntervalMinutes: env.SWEEP_INTERVAL_MINUTES,
    rateLimitWritesPerMin: env.RATE_LIMIT_WRITES_PER_MIN,
    rateLimitUploadsPerMin: env.RATE_LIMIT_UPLOADS_PER_MIN,
    rateLimitPerIpPerMin: env.RATE_LIMIT_PER_IP_PER_MIN,
    rateLimitAuthFailuresPerIpPerMin: env.RATE_LIMIT_AUTH_FAILURES_PER_IP_PER_MIN,
    purgeMinIntervalMs: env.PURGE_MIN_INTERVAL_MS,
    purgeWaitMs: env.PURGE_WAIT_MS,
    logLevel: env.LOG_LEVEL,
    cachePurgeHookUrl: env.CACHE_PURGE_HOOK_URL,
    cachePurgeHookAuthToken: env.CACHE_PURGE_HOOK_AUTH_TOKEN,
    renderCacheMaxEntries: env.RENDER_CACHE_MAX_ENTRIES,
    ga4MeasurementId: env.GA4_MEASUREMENT_ID,
    gscVerificationToken: env.GSC_VERIFICATION_TOKEN,
    declineRedirectUrl: env.DECLINE_REDIRECT_URL
  });

  // Security invariant: renderer MUST run on a separate origin from Auth Arcana.
  // Single-domain mode (RENDERER_ORIGIN === API_ORIGIN, e.g. https://arcanada.page)
  // is allowed because the renderer enforces opaque-origin browser isolation via
  // CSP sandbox (without allow-same-origin), one hash-pinned script, and cookie stripping;
  // the viewer shell on the same address carries no author markup.
  const rendererUrl = new URL(parsed.rendererOrigin);
  const authUrl = new URL(parsed.authIssuer);

  if (rendererUrl.origin === authUrl.origin) {
    throw new Error(
      `Security invariant violation: RENDERER_ORIGIN (${rendererUrl.origin}) MUST differ from AUTH_ISSUER (${authUrl.origin})`
    );
  }

  return parsed;
}

/**
 * Pilot admissions delivered through main: one Auth Arcana subject per line,
 * `#` starts a comment. A configured file that cannot be read fails closed at
 * startup rather than silently admitting nobody it was meant to admit.
 */
export function readPilotSubjectsFile(path: string | undefined): string[] {
  if (!path) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean);
}
