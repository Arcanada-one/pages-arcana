import crypto from "node:crypto";
import type { AppConfig } from "../config.js";
import type { PilotMetrics } from "../storage/metrics.js";

export interface PageViewPayload {
  pageLocation: string;
  pageTitle: string;
  visibility: "unlisted" | "private";
  clientHint?: string;
  userAgent?: string;
  pageReferrer?: string;
  visitorCountry?: string;
}

const BOT_UA_PATTERN =
  /(telegrambot|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|facebookexternalhit|facebot|googlebot|bingbot|yandexbot|baiduspider|duckduckbot|applebot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|oai-searchbot|perplexitybot|content-brain|headlesschrome|playwright|puppeteer|lighthouse|uptime|pingdom|statuscake|curl\/|wget\/|python-urllib|python-requests|go-http-client|httpie|\bbot\b|\bcrawler\b|\bspider\b)/i;

export function isBotUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return BOT_UA_PATTERN.test(userAgent);
}

function sanitizeReferrer(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    return `${u.origin}${u.pathname}`.slice(0, 256);
  } catch {
    return undefined;
  }
}

export interface AnalyticsTracker {
  isConfigured(): boolean;
  trackPageView(payload: PageViewPayload): Promise<boolean>;
}

/**
 * Generates an anonymous, non-PII GA4 client_id (<uint32>.<uint32>) derived from
 * a daily-rotated hash of request hints (never storing raw IP or User-Agent).
 */
function buildAnonymousClientId(clientHint?: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const seed = clientHint ? `${day}:${clientHint}` : crypto.randomBytes(16).toString("hex");
  const digest = crypto.createHash("sha256").update(seed).digest();
  const partA = digest.readUInt32BE(0) || 1;
  const partB = digest.readUInt32BE(4) || 1;
  return `${partA}.${partB}`;
}

/**
 * Generates a 30-minute bucketed Unix timestamp (seconds) string for GA4 session_id
 * so Measurement Protocol page_view events are consistently counted in GA4 Realtime
 * and standard reports.
 */
function buildSessionId(nowMs = Date.now()): string {
  return String(Math.floor(nowMs / 1_800_000) * 1800);
}

/**
 * Non-blocking server-side GA4 Measurement Protocol tracker.
 * Used by the isolated renderer origin so rendered user HTML stays strictly zero-JS
 * (CSP script-src 'none'; sandbox) while every visit is still counted in GA4.
 * Never logs or exposes ga4ApiSecret.
 */
export class Ga4MeasurementProtocolTracker implements AnalyticsTracker {
  private readonly measurementId: string;
  private readonly apiSecret: string;
  private readonly endpoint: string;
  private readonly metrics: PilotMetrics;
  private readonly fetchFn: typeof fetch;

  constructor(config: AppConfig, metrics: PilotMetrics, fetchFn: typeof fetch = fetch) {
    this.measurementId = config.ga4MeasurementId;
    this.apiSecret = config.ga4ApiSecret;
    this.endpoint = config.ga4MpEndpoint;
    this.metrics = metrics;
    this.fetchFn = fetchFn;
  }

  isConfigured(): boolean {
    return Boolean(this.measurementId && this.apiSecret);
  }

  async trackPageView(payload: PageViewPayload): Promise<boolean> {
    if (!this.isConfigured() || isBotUserAgent(payload.userAgent)) {
      return false;
    }

    const url = new URL(this.endpoint);
    url.searchParams.set("measurement_id", this.measurementId);
    url.searchParams.set("api_secret", this.apiSecret);

    const body = JSON.stringify({
      client_id: buildAnonymousClientId(payload.clientHint),
      events: [
        {
          name: "page_view",
          params: {
            page_location: payload.pageLocation,
            page_title: payload.pageTitle.slice(0, 120),
            page_visibility: payload.visibility,
            engagement_time_msec: 100,
            session_id: buildSessionId(),
            ...(sanitizeReferrer(payload.pageReferrer) ? { page_referrer: sanitizeReferrer(payload.pageReferrer) } : {}),
            ...(payload.visitorCountry && /^[A-Z]{2}$/i.test(payload.visitorCountry)
              ? { visitor_country: payload.visitorCountry.toUpperCase() }
              : {})
          }
        }
      ]
    });

    try {
      const resp = await this.fetchFn(url.toString(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(3000)
      });
      if (resp.ok) {
        this.metrics.inc("ga4_mp_ok");
        return true;
      }
      this.metrics.inc("ga4_mp_errors");
      return false;
    } catch {
      this.metrics.inc("ga4_mp_errors");
      return false;
    }
  }
}
