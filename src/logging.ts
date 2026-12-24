import type { FastifyInstance, FastifyRequest, FastifyServerOptions } from "fastify";

// PA-SEC-12: structured request logs for both origins, with every credential and capability URL removed.

/**
 * Client address. The host proxy sets X-Real-IP to the visitor address it accepted from Cloudflare's ranges only, so
 * that header wins; a client-supplied CF-Connecting-IP is used only when no proxy header is present (local runs).
 */
export function clientAddress(request: Pick<FastifyRequest, "headers" | "ip">): string {
  const real = request.headers["x-real-ip"];
  if (typeof real === "string" && real.length > 0 && real.length <= 64) return real;
  const cf = request.headers["cf-connecting-ip"];
  if (typeof cf === "string" && cf.length > 0 && cf.length <= 64) return cf;
  return request.ip;
}

/** Answers unmatched routes without echoing the URL (the default handler would log the raw path). */
export function quietNotFound(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "NOT_FOUND", message: "Not found" }));
}

const VERBATIM_PATHS = new Set(["/", "/health", "/ready", "/robots.txt", "/llms.txt", "/decline", "/sitemap.xml"]);

/**
 * Path safe to log. The query string is dropped (it may carry tokens). On the API origin the path is kept (page
 * and asset ids are not credentials). Elsewhere a path can be a capability (share token, short code), so only its
 * first segment is kept when that is a fixed route word, and every other segment becomes "[redacted]".
 */
export function redactPath(url: string): string {
  const path = url.split("?", 1)[0] ?? "";
  if (VERBATIM_PATHS.has(path) || path.startsWith("/api/") || /^\/(en|ru|zh-Hans|zh-hans)\/?$/.test(path)) {
    return path;
  }
  if (/^\/[a-z-]+\.(css|js|txt|xml)$/.test(path)) return path;
  const segments = path.split("/").slice(1);
  return (
    "/" +
    segments
      .map((seg, i) => (i === 0 && /^(v|a|p|e|assets)$/.test(seg) ? seg : seg === "" ? "" : "[redacted]"))
      .join("/")
  );
}

export function loggerOptions(level: string): FastifyServerOptions["logger"] {
  return {
    level,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "headers.authorization",
        "headers.cookie",
        "res.headers['set-cookie']"
      ],
      censor: "[redacted]"
    },
    serializers: {
      req(req: { method: string; url: string; headers?: Record<string, unknown>; ip?: string }) {
        return {
          method: req.method,
          url: redactPath(req.url),
          ip: req.headers ? clientAddress({ headers: req.headers as FastifyRequest["headers"], ip: req.ip ?? "" }) : req.ip
        };
      }
    }
  };
}
