import { loadConfig } from "../config.js";
import { AuthArcanaVerifier } from "../auth/verifier.js";
import { PagesStore } from "../storage/sqlite-store.js";
import { PilotMetrics } from "../storage/metrics.js";
import { createApiApp } from "./app.js";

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
const app = createApiApp({ config, store, verifier, metrics });

app
  .listen({ host: config.apiHost, port: config.apiPort })
  .then((addr) => {
    console.log(`Pages Arcana Control API listening at ${addr}`);
  })
  .catch((err) => {
    console.error("Failed to start Pages Arcana Control API:", err);
    process.exit(1);
  });
