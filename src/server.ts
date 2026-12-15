import { loadConfig } from "./config.js";
import { AuthArcanaVerifier } from "./auth/verifier.js";
import { PagesStore } from "./storage/sqlite-store.js";
import { PilotMetrics } from "./storage/metrics.js";
import { RenderCache } from "./renderer/cache.js";
import { createApiApp } from "./api/app.js";
import { createRendererApp } from "./renderer/app.js";
import { startSweeper } from "./storage/sweeper.js";
import { loggerOptions } from "./logging.js";

const config = loadConfig();
const store = new PagesStore(config);
const verifier = new AuthArcanaVerifier({
  issuer: config.authIssuer,
  jwksUri: config.authJwksUri,
  audience: config.authAudience,
  introspectionUrl: config.authIntrospectionUrl || undefined,
  introspectionClientId: config.authIntrospectionClientId || undefined,
  introspectionClientSecret: config.authIntrospectionClientSecret || undefined
});
const metrics = new PilotMetrics();
const cache = new RenderCache(config.renderCacheMaxEntries);

// PA-SEC-12: structured logs on both origins; credentials and capability URLs are redacted (src/logging.ts).
const logger = loggerOptions(config.logLevel);
const apiApp = createApiApp({ config, store, verifier, metrics, cachePurger: cache, logger });
const rendererApp = createRendererApp({ config, store, verifier, metrics, cache, logger });

// PA-SEC-05: purge expired pages and leftover deleted content, at start-up and on an interval.
startSweeper(store, config, cache);

Promise.all([
  apiApp.listen({ host: config.apiHost, port: config.apiPort }),
  rendererApp.listen({ host: config.rendererHost, port: config.rendererPort })
])
  .then(([apiAddr, rendererAddr]) => {
    console.log(`Pages Arcana Control API listening at ${apiAddr}`);
    console.log(`Pages Arcana Isolated Renderer listening at ${rendererAddr}`);
  })
  .catch((err) => {
    console.error("Failed to start Pages Arcana services:", err);
    process.exit(1);
  });
