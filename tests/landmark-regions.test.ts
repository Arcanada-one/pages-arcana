import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet, type KeyLike } from "jose";
import { loadConfig } from "../src/config.js";
import { AuthArcanaVerifier } from "../src/auth/verifier.js";
import { PagesStore } from "../src/storage/sqlite-store.js";
import { PilotMetrics } from "../src/storage/metrics.js";
import { RenderCache } from "../src/renderer/cache.js";
import { createApiApp } from "../src/api/app.js";
import { createRendererApp } from "../src/renderer/app.js";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type ParentNode = DefaultTreeAdapterTypes.ParentNode;

interface RegionInfo {
  tagName: string;
  className: string;
  name: string;
}

interface NestedRegionViolation {
  outer: RegionInfo;
  inner: RegionInfo;
}

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function isParentNode(node: Node): node is ParentNode {
  return "childNodes" in node && Array.isArray((node as ParentNode).childNodes);
}

function getAttr(el: Element, name: string): string | null {
  const lower = name.toLowerCase();
  const found = el.attrs.find((a) => a.name.toLowerCase() === lower);
  return found ? found.value : null;
}

function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function getTextContent(node: Node): string {
  if ("value" in node && node.nodeName === "#text") {
    return node.value;
  }
  if (!isParentNode(node)) return "";
  return node.childNodes.map(getTextContent).join("");
}

function indexById(root: Node, out = new Map<string, Element>()): Map<string, Element> {
  if (isElement(root)) {
    const id = getAttr(root, "id");
    if (id && !out.has(id)) out.set(id, root);
  }
  if (isParentNode(root)) {
    for (const child of root.childNodes) indexById(child, out);
  }
  return out;
}

function computeAccessibleName(el: Element, byId: Map<string, Element>): string {
  const labelledBy = getAttr(el, "aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy
      .trim()
      .split(/\s+/)
      .map((id) => {
        const ref = byId.get(id);
        return ref ? normalizeName(getTextContent(ref)) : "";
      })
      .filter(Boolean);
    if (parts.length > 0) return normalizeName(parts.join(" "));
  }
  const ariaLabel = getAttr(el, "aria-label");
  if (ariaLabel) {
    const norm = normalizeName(ariaLabel);
    if (norm) return norm;
  }
  const title = getAttr(el, "title");
  if (title) {
    const norm = normalizeName(title);
    if (norm) return norm;
  }
  return "";
}

function getNamedRegionInfo(el: Element, byId: Map<string, Element>): RegionInfo | null {
  const explicitRole = getAttr(el, "role")?.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const isRegionRole =
    explicitRole === "region" || (explicitRole === "" && el.tagName.toLowerCase() === "section");
  if (!isRegionRole) return null;

  const name = computeAccessibleName(el, byId);
  if (!name) return null;

  return {
    tagName: el.tagName.toLowerCase(),
    className: getAttr(el, "class") ?? "",
    name
  };
}

function auditRegions(html: string): { regions: RegionInfo[]; violations: NestedRegionViolation[] } {
  const doc = parse(html);
  const byId = indexById(doc);
  const regions: RegionInfo[] = [];
  const violations: NestedRegionViolation[] = [];

  function walk(node: Node, ancestorRegions: RegionInfo[]): void {
    let nextAncestors = ancestorRegions;
    if (isElement(node)) {
      const info = getNamedRegionInfo(node, byId);
      if (info) {
        regions.push(info);
        const normName = info.name.toLowerCase();
        for (const ancestor of ancestorRegions) {
          if (ancestor.name.toLowerCase() === normName) {
            violations.push({ outer: ancestor, inner: info });
          }
        }
        nextAncestors = [...ancestorRegions, info];
      }
    }
    if (isParentNode(node)) {
      for (const child of node.childNodes) {
        walk(child, nextAncestors);
      }
    }
  }

  walk(doc, []);
  return { regions, violations };
}

describe("Landmark region uniqueness across rendered HTML pages", () => {
  let tmpDir: string;
  let privateKey: KeyLike;
  let localJwks: JSONWebKeySet;
  const stores: PagesStore[] = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-regions-"));
    const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "regions-test-key";
    pubJwk.alg = "EdDSA";
    localJwks = { keys: [pubJwk] };
  });

  afterAll(() => {
    for (const s of stores) s.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function mint(sub: string, scope: string) {
    return new SignJWT({ sub, scope })
      .setProtectedHeader({ alg: "EdDSA", kid: "regions-test-key" })
      .setIssuer("https://auth.arcanada.ai")
      .setAudience("pages-arcana")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  }

  it.each([
    { url: "/en/", ga4: false, expectedRegions: 1 },
    { url: "/ru/", ga4: false, expectedRegions: 1 },
    { url: "/zh-Hans/", ga4: false, expectedRegions: 1 },
    { url: "/en/", ga4: true, expectedRegions: 2 },
    { url: "/ru/", ga4: true, expectedRegions: 2 },
    { url: "/zh-Hans/", ga4: true, expectedRegions: 2 }
  ])(
    "has no named region nested inside an ancestor region of the same name on $url (ga4=$ga4)",
    async ({ url, ga4, expectedRegions }) => {
      const dataDir = fs.mkdtempSync(path.join(tmpDir, "landing-"));
      const config = loadConfig({
        DATA_DIR: dataDir,
        API_ORIGIN: "https://arcanada.page",
        RENDERER_ORIGIN: "https://render.arcanada.page",
        ...(ga4 ? { GA4_MEASUREMENT_ID: "G-T6YF9YN75K" } : {})
      });
      const store = new PagesStore(config);
      stores.push(store);
      const verifier = new AuthArcanaVerifier({
        issuer: config.authIssuer,
        jwksUri: config.authJwksUri,
        audience: config.authAudience,
        localJwks
      });
      const api = createApiApp({ config, store, verifier, metrics: new PilotMetrics() });

      const res = await api.inject({ method: "GET", url });
      expect(res.statusCode).toBe(200);

      const { regions, violations } = auditRegions(res.body);
      expect(violations).toEqual([]);
      expect(regions).toHaveLength(expectedRegions);
      expect(regions.some((r) => r.className.split(/\s+/).includes("disclosure-section"))).toBe(true);
    }
  );

  it("has no nested same-name region landmarks on isolated rendered pages (unlisted and private preview)", async () => {
    const dataDir = fs.mkdtempSync(path.join(tmpDir, "renderer-"));
    const config = loadConfig({
      DATA_DIR: dataDir,
      API_ORIGIN: "https://arcanada.page",
      RENDERER_ORIGIN: "https://render.arcanada.page",
      PILOT_ALLOWED_SUBJECTS: "region-owner"
    });
    const store = new PagesStore(config);
    stores.push(store);
    const verifier = new AuthArcanaVerifier({
      issuer: config.authIssuer,
      jwksUri: config.authJwksUri,
      audience: config.authAudience,
      localJwks
    });
    const metrics = new PilotMetrics();
    const cache = new RenderCache(50);
    const api = createApiApp({ config, store, verifier, metrics, cachePurger: cache });
    const renderer = createRendererApp({ config, store, verifier, metrics, cache });

    const token = await mint("region-owner", "pages:read pages:write pages:share");
    const created = (
      await api.inject({
        method: "POST",
        url: "/api/v1/pages",
        headers: { authorization: `Bearer ${token}` },
        payload: {
          title: "Region Audit Sample",
          html: [
            '<pa-kpi-grid columns="2"><pa-metric label="Uptime" value="99.9%"></pa-metric></pa-kpi-grid>',
            '<pa-callout tone="info" title="Note"><p>Static note.</p></pa-callout>',
            '<pa-bar-chart title="Latency"><pa-bar label="p50" percent="40" display="40ms"></pa-bar></pa-bar-chart>',
            '<pa-timeline title="Milestones"><pa-milestone date="2026-12" title="Ship" status="done"></pa-milestone></pa-timeline>'
          ].join("\n"),
          css: ""
        }
      })
    ).json();

    const shared = (
      await api.inject({
        method: "POST",
        url: `/api/v1/pages/${created.id}/share`,
        headers: { authorization: `Bearer ${token}` },
        payload: { visibility: "unlisted" }
      })
    ).json();

    const unlistedRes = await renderer.inject({
      method: "GET",
      url: `${new URL(shared.links.unlisted).pathname}?frame=1`
    });
    expect(unlistedRes.statusCode).toBe(200);
    expect(auditRegions(unlistedRes.body).violations).toEqual([]);

    const privateRes = await renderer.inject({
      method: "GET",
      url: `/p/${created.id}`,
      headers: { authorization: `Bearer ${token}` }
    });
    expect(privateRes.statusCode).toBe(200);
    expect(auditRegions(privateRes.body).violations).toEqual([]);
  });
});
