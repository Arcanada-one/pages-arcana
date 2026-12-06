import { loadConfig } from "../config.js";
import { AuthArcanaVerifier } from "../auth/verifier.js";
import { PagesStore } from "../storage/sqlite-store.js";
import { PilotMetrics } from "../storage/metrics.js";
import { RenderCache } from "./cache.js";
import { createRendererApp } from "./app.js";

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
const app = createRendererApp({ config, store, verifier, metrics, cache });

app
  .listen({ host: config.rendererHost, port: config.rendererPort })
  .then((addr) => {
    console.log(`Pages Arcana Isolated Renderer listening at ${addr}`);
  })
  .catch((err) => {
    console.error("Failed to start Pages Arcana Isolated Renderer:", err);
    process.exit(1);
  });
