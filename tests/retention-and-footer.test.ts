import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { runSweep } from "../src/storage/sweeper.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";

const DAY = 86_400_000;

describe("PA-16..PA-20: dark-mode Fz7qsK0k fixes, 2-state theme, mandatory/paid footer, and retention policy", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-pa16-20-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "pa16-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope = "pages:read pages:write pages:share") {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "pa16-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  function buildStack(env: Record<string, string> = {}) {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "stack-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://arcanada.page",
      PUBLIC_BETA_UPLOADS_ENABLED: "true",
      PILOT_ALLOWED_SUBJECTS: "arcanada-internal",
      PAID_PERMANENT_STORAGE_SUBJECTS: "paid-permanent-user",
      PAID_CUSTOM_FOOTER_SUBJECTS: "paid-footer-user",
      ...env
    });
    const store = new PagesStore(config);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(100);
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache });
    return { api, renderer, store, config, cache };
  }

  it("PA-16 & PA-17: Fz7qsK0k-style article overrides p.ask, div.take, tr.marked, article.note cleanly in dark mode with 2-state Light/Dark + localStorage", async () => {
    const { api, renderer, store } = buildStack();
    const token = await mint("arcanada-internal");
    const page = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Fz7qsK0k Regression",
          archetype: "report",
          html: `<article class="note"><header class="cover"><h1>Title</h1></header><div class="body"><p class="ask">Question box</p><div class="take"><strong>Takeaway</strong><p>Details</p></div><table><tbody><tr class="marked"><td>Row</td><td>100%</td></tr></tbody></table></div></article>`,
          css: `.note{background:#fff}.note .ask{background:#fbf4e8;color:#523e21}.note .take{background:#e7f5ee;color:#123b36}.note .marked{background:#e7f5ee;color:#134738}`
        }
      })
    ).json();
    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${page.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const res = await renderer.inject({ method: "GET", url: `/${shared.shortCode}?frame=1` });
    expect(res.statusCode).toBe(200);
    // Only Light and Dark radios exist (no Auto)
    expect(res.body).toContain('id="pa-theme-light"');
    expect(res.body).toContain('id="pa-theme-dark"');
    expect(res.body).not.toContain('id="pa-theme-auto"');
    // Opened on its own the document follows prefers-color-scheme; the viewer shell persists the choice to localStorage
    expect(res.body).toContain("prefers-color-scheme: dark");
    const shell = await renderer.inject({ method: "GET", url: `/${shared.shortCode}` });
    expect(shell.body).toContain("pages_arcana_theme");
    expect(shell.body).toContain("prefers-color-scheme: dark");
    expect(shell.body).toContain("localStorage.setItem");
    // Dark-mode overrides cover p/li/h* and Fz7qsK0k callout/table highlight classes
    expect(res.body).toContain(".take, .ask,");
    expect(res.body).toContain("tr.marked,");
    store.close();
  });

  it("PA-18: renders mandatory Arcanada footer by default; custom footer is gated to paid accounts and configurable via account settings", async () => {
    const { api, renderer, store } = buildStack();
    const freeToken = await mint("external-free-user");
    const paidToken = await mint("paid-footer-user");

    // Non-paid user cannot set custom footer
    const denied = await api.inject({
      method: "PUT",
      url: "/api/v1/account/settings",
      headers: { authorization: `Bearer ${freeToken}` },
      payload: { customFooterText: "My Custom Brand", customFooterUrl: "https://example.com" }
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toBe("ENTITLEMENT_CUSTOM_FOOTER_REQUIRED");

    // Non-paid user page gets mandatory Arcanada default footer
    const freePage = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${freeToken}` },
        payload: { title: "Free Page", archetype: "report", html: "<p>Hi</p>", css: "" }
      })
    ).json();
    const freeShared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${freePage.id}/share`,
        headers: { authorization: `Bearer ${freeToken}` },
        payload: { visibility: "unlisted" }
      })
    ).json();
    const freeHtml = (await renderer.inject({ method: "GET", url: `/${freeShared.shortCode}?frame=1` })).body;
    expect(freeHtml).toContain('<footer class="pa-platform-footer"');
    expect(freeHtml).toContain('href="https://arcanada.page/"');
    expect(freeHtml).toContain('href="https://arcanada.ai/"');
    expect(freeHtml).toContain("Arcanada");

    // Paid user gets default footer until they configure a custom footer in their cabinet
    const paidPage = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${paidToken}` },
        payload: { title: "Paid Page", archetype: "report", html: "<p>Paid</p>", css: "" }
      })
    ).json();
    const paidShared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${paidPage.id}/share`,
        headers: { authorization: `Bearer ${paidToken}` },
        payload: { visibility: "unlisted" }
      })
    ).json();
    const paidDefaultHtml = (await renderer.inject({ method: "GET", url: `/${paidShared.shortCode}?frame=1` })).body;
    expect(paidDefaultHtml).toContain('href="https://arcanada.ai/"');

    // Paid user sets custom footer (HTML escaped)
    const setCustom = await api.inject({
      method: "PUT",
      url: "/api/v1/account/settings",
      headers: { authorization: `Bearer ${paidToken}` },
      payload: { customFooterText: "Acme Reports <2026>", customFooterUrl: "https://acme.example/" }
    });
    expect(setCustom.statusCode).toBe(200);
    expect(setCustom.json().customFooterText).toBe("Acme Reports <2026>");

    const paidCustomHtml = (await renderer.inject({ method: "GET", url: `/${paidShared.shortCode}?frame=1` })).body;
    expect(paidCustomHtml).toContain("Acme Reports &lt;2026&gt;");
    expect(paidCustomHtml).toContain('href="https://acme.example/"');
    expect(paidCustomHtml).not.toContain('href="https://arcanada.ai/"');
    store.close();
  });

  it("PA-19 & PA-20: Arcanada pages are permanent by default (hide/delete only); external users get backup-style TTL unless paid permanent storage is enabled", async () => {
    const { api, renderer, store, config, cache } = buildStack();
    const internalToken = await mint("arcanada-internal");
    const externalToken = await mint("external-free-user");
    const paidPermToken = await mint("paid-permanent-user");

    // 1. Arcanada internal page -> permanent by default, expiresAt: null
    const internalPage = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${internalToken}` },
        payload: { title: "Internal Permanent", archetype: "report", html: "<p>Forever</p>", css: "" }
      })
    ).json();
    expect(internalPage.permanent).toBe(true);
    expect(internalPage.expiresAt).toBeNull();
    const internalShared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${internalPage.id}/share`,
        headers: { authorization: `Bearer ${internalToken}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    // 2. External free user -> backup-style finite TTL by default, and 403 if requesting permanent: true
    const externalDenied = await api.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${externalToken}` },
      payload: { title: "Denied Permanent", archetype: "report", html: "<p>No</p>", css: "", permanent: true }
    });
    expect(externalDenied.statusCode).toBe(403);
    expect(externalDenied.json().error).toBe("ENTITLEMENT_PERMANENT_STORAGE_REQUIRED");

    const externalPage = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${externalToken}` },
        payload: { title: "External Standard TTL", archetype: "report", html: "<p>Temp</p>", css: "", ttlDays: 7 }
      })
    ).json();
    expect(externalPage.permanent).toBe(false);
    expect(externalPage.expiresAt).toBeTruthy();

    // 3. Paid external user with permanentStorage entitlement -> allowed permanent: true
    const paidPermPage = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${paidPermToken}` },
        payload: { title: "Paid Permanent", archetype: "report", html: "<p>Paid Forever</p>", css: "", permanent: true }
      })
    ).json();
    expect(paidPermPage.permanent).toBe(true);
    expect(paidPermPage.expiresAt).toBeNull();

    // 4. Advance time by 400 days and run sweeper:
    //    - externalPage is tombstoned (backup retention expired)
    //    - internalPage & paidPermPage SURVIVE untouched!
    const futureNow = Date.now() + 400 * DAY;
    const sweepReport = runSweep(store, config, cache, () => {}, futureNow);
    expect(sweepReport.expiredTombstoned).toBe(1);
    expect(store.getPageById(externalPage.id)?.status).toBe("deleted");
    expect(store.getPageById(internalPage.id)?.status).toBe("active");
    expect(store.getPageById(paidPermPage.id)?.status).toBe("active");
    expect(store.getActivePageByShortCode(internalShared.shortCode, futureNow)?.id).toBe(internalPage.id);

    // 5. Internal page can still be hidden (private) or explicitly deleted
    const hidden = await api.inject({
      method: "POST",
      url: `/api/v1/pages/${internalPage.id}/share`,
      headers: { authorization: `Bearer ${internalToken}` },
      payload: { visibility: "private" }
    });
    expect(hidden.statusCode).toBe(200);
    expect((await renderer.inject({ method: "GET", url: `/${internalShared.shortCode}` })).statusCode).toBe(404);

    const deleted = await api.inject({
      method: "DELETE",
      url: `/api/v1/pages/${internalPage.id}`,
      headers: { authorization: `Bearer ${internalToken}` }
    });
    expect(deleted.statusCode).toBe(200);
    expect(store.getPageById(internalPage.id)?.status).toBe("deleted");
    store.close();
  });

  it("PA-25: keeps 128 KiB HTML limit for free external users and grants 2 MiB HTML limit to Arcanada internal & paid accounts", async () => {
    const { api, store } = buildStack({ PAID_EXTENDED_LIMITS_SUBJECTS: "paid-pro-user" });
    const freeToken = await mint("external-free-user");
    const internalToken = await mint("arcanada-internal");
    const paidToken = await mint("paid-pro-user");

    const freeEnt = (
      await api.inject({ method: "GET", url: "/api/v1/entitlement", headers: { authorization: `Bearer ${freeToken}` } })
    ).json();
    const internalEnt = (
      await api.inject({ method: "GET", url: "/api/v1/entitlement", headers: { authorization: `Bearer ${internalToken}` } })
    ).json();
    const paidEnt = (
      await api.inject({ method: "GET", url: "/api/v1/entitlement", headers: { authorization: `Bearer ${paidToken}` } })
    ).json();
    expect(freeEnt.entitlement.limits.maxHtmlBytes).toBe(131072);
    expect(internalEnt.entitlement.limits.maxHtmlBytes).toBe(2 * 1024 * 1024);
    expect(paidEnt.entitlement.limits.maxHtmlBytes).toBe(2 * 1024 * 1024);

    const bigHtml = `<p>${"a".repeat(300_000)}</p>`; // ~300 KB (> 128 KiB, < 2 MiB)
    const tooBigHtml = `<p>${"a".repeat(2 * 1024 * 1024 + 100)}</p>`; // > 2 MiB

    // Free external user rejected at 128 KiB
    const freeRes = await api.inject({
      method: "POST",
      url: "/api/v1/pages",
      headers: { authorization: `Bearer ${freeToken}` },
      payload: { title: "Too Big Free", archetype: "report", html: bigHtml, css: "" }
    });
    expect(freeRes.statusCode).toBe(413);
    expect(freeRes.json().error).toBe("QUOTA_HTML_TOO_LARGE");

    // Arcanada internal & paid users succeed on 300 KB create + update, and cap at 2 MiB
    for (const tok of [internalToken, paidToken]) {
      const created = await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${tok}` },
        payload: { title: "Large Report", archetype: "report", html: bigHtml, css: "" }
      });
      expect(created.statusCode).toBe(201);
      const updated = await api.inject({
        method: "PUT",
        url: `/api/v1/pages/${created.json().id}`,
        headers: { authorization: `Bearer ${tok}` },
        payload: { html: bigHtml + "<p>v2</p>" }
      });
      expect(updated.statusCode).toBe(200);
      const overCap = await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${tok}` },
        payload: { title: "Over 2 MiB", archetype: "report", html: tooBigHtml, css: "" }
      });
      expect(overCap.statusCode).toBe(413);
      expect(overCap.json().error).toBe("QUOTA_HTML_TOO_LARGE");
    }
    store.close();
  });
});
