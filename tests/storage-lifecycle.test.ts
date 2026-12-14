import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadConfig } from "../src/config.js";
import { PagesStore, StoreError } from "../src/storage/sqlite-store.js";
import { runSweep } from "../src/storage/sweeper.js";

// PA-SEC-05: delete removes content, expired pages are purged, storage is bounded.

const DAY = 86_400_000;
let dirs: string[] = [];
let stores: PagesStore[] = [];

function makeStore(env: Record<string, string> = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-sec05-"));
  dirs.push(dataDir);
  const config = loadConfig({
    DATA_DIR: dataDir,
    API_ORIGIN: "http://127.0.0.1:3810",
    RENDERER_ORIGIN: "http://127.0.0.1:3811",
    ...env
  });
  const store = new PagesStore(config);
  stores.push(store);
  return { store, config, dataDir, dbPath: path.join(dataDir, "pages-arcana.db") };
}

function rawRow(dbPath: string, id: string) {
  const db = new DatabaseSync(dbPath);
  try {
    return db.prepare(`SELECT title, html, css, html_bytes, css_bytes, status, revocation_epoch FROM pages WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
  } finally {
    db.close();
  }
}

const PNG_1x1 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex"
);

afterEach(() => {
  for (const s of stores) s.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  stores = [];
  dirs = [];
});

describe("PA-SEC-05 storage lifecycle", () => {
  it("delete leaves a tombstone without title, html or css, and removes image files", () => {
    const { store, dataDir, dbPath } = makeStore();
    const marker = "SECRET-MARKER-" + "x".repeat(12_000); // forces overflow pages
    const page = store.createPage({ ownerSub: "a", title: "Private title", archetype: "report", html: `<p>${marker}</p>`, css: "p{color:red}" });
    store.addAsset({ pageId: page.id, ownerSub: "a", filename: "a.png", mimeType: "image/png", width: 1, height: 1, data: PNG_1x1 });
    expect(fs.existsSync(path.join(dataDir, "blobs", page.id))).toBe(true);

    store.deletePage({ pageId: page.id, ownerSub: "a" });

    const row = rawRow(dbPath, page.id)!;
    expect(row).toMatchObject({ title: "", html: "", css: "", html_bytes: 0, css_bytes: 0, status: "deleted" });
    expect(Number(row.revocation_epoch)).toBe(page.revocationEpoch + 1);
    expect(fs.existsSync(path.join(dataDir, "blobs", page.id))).toBe(false);
    expect(store.listAssetsForPage(page.id)).toHaveLength(0);

    // delete itself checkpoints: without any sweep, the content is in neither the database file nor the WAL
    const onDisk = Buffer.concat(
      ["pages-arcana.db", "pages-arcana.db-wal"]
        .map((f) => path.join(dataDir, f))
        .filter((f) => fs.existsSync(f))
        .map((f) => fs.readFileSync(f))
    );
    expect(onDisk.includes(Buffer.from("SECRET-MARKER"))).toBe(false);
    expect(onDisk.includes(Buffer.from("Private title"))).toBe(false);
  });

  it("compactFreePages removes content freed before secure_delete was enabled", () => {
    const { store, dataDir, dbPath } = makeStore();
    const page = store.createPage({ ownerSub: "a", title: "t", archetype: "report", html: "<p>" + "OLD-FREED-".repeat(2000) + "</p>", css: "" });
    store.close();
    stores = stores.filter((s) => s !== store);
    const db = new DatabaseSync(dbPath);
    db.exec(`PRAGMA secure_delete = OFF`);
    db.prepare(`UPDATE pages SET html = '<p>short</p>' WHERE id = ?`).run(page.id); // frees overflow pages, not zeroed
    db.exec(`PRAGMA wal_checkpoint(TRUNCATE)`);
    db.close();
    const dbFile = path.join(dataDir, "pages-arcana.db");
    expect(fs.readFileSync(dbFile).includes(Buffer.from("OLD-FREED-"))).toBe(true);

    const { store: reopened } = { store: new PagesStore(loadConfig({ DATA_DIR: dataDir, API_ORIGIN: "http://127.0.0.1:3810", RENDERER_ORIGIN: "http://127.0.0.1:3811" })) };
    stores.push(reopened);
    expect(reopened.compactFreePages()).toBeGreaterThan(0);
    expect(fs.readFileSync(dbFile).includes(Buffer.from("OLD-FREED-"))).toBe(false);
    expect(reopened.compactFreePages()).toBe(0);
  });

  it("sweeper tombstones pages expired longer than the grace period and keeps the recent ones", () => {
    const { store, config, dataDir, dbPath } = makeStore({ EXPIRED_PAGE_GRACE_DAYS: "7" });
    const now = Date.now();
    const old = store.createPage({ ownerSub: "a", title: "old", archetype: "report", html: "<p>old</p>", css: "", ttlDays: 1, now: now - 10 * DAY });
    store.addAsset({ pageId: old.id, ownerSub: "a", filename: "o.png", mimeType: "image/png", width: 1, height: 1, data: PNG_1x1, now: now - 10 * DAY });
    const recent = store.createPage({ ownerSub: "a", title: "recent", archetype: "report", html: "<p>recent</p>", css: "", ttlDays: 1, now: now - 3 * DAY });
    const live = store.createPage({ ownerSub: "a", title: "live", archetype: "report", html: "<p>live</p>", css: "" });

    const purged: string[] = [];
    const lines: string[] = [];
    const report = runSweep(store, config, { purgePage: (id) => purged.push(id) }, (l) => lines.push(l), now);

    expect(report.expiredTombstoned).toBe(1);
    expect(purged).toEqual([old.id]);
    expect(rawRow(dbPath, old.id)).toMatchObject({ status: "deleted", html: "", title: "" });
    expect(fs.existsSync(path.join(dataDir, "blobs", old.id))).toBe(false);
    expect(rawRow(dbPath, recent.id)).toMatchObject({ status: "active", html: "<p>recent</p>" });
    expect(rawRow(dbPath, live.id)).toMatchObject({ status: "active" });
    expect(JSON.parse(lines[0]).event).toBe("pages_sweep");
  });

  it("sweeper blanks deleted rows that still hold content (rows deleted before the fix)", () => {
    const { store, dbPath } = makeStore();
    const page = store.createPage({ ownerSub: "a", title: "legacy", archetype: "report", html: "<p>legacy</p>", css: "a{}" });
    const db = new DatabaseSync(dbPath);
    db.prepare(`UPDATE pages SET status = 'deleted' WHERE id = ?`).run(page.id); // the pre-fix delete
    db.close();

    const result = store.sweep();
    expect(result.deletedContentPurged).toBe(1);
    expect(rawRow(dbPath, page.id)).toMatchObject({ title: "", html: "", css: "", status: "deleted" });
    expect(store.sweep().deletedContentPurged).toBe(0);
  });

  it("refuses writes past the account's rolling byte budget, and delete does not refill it", () => {
    const { store } = makeStore({ MAX_WRITE_BYTES_PER_ACCOUNT_PER_WINDOW: "3000", WRITE_BUDGET_WINDOW_HOURS: "24" });
    const html = "<p>" + "y".repeat(1000) + "</p>";
    const now = Date.now();
    const p1 = store.createPage({ ownerSub: "a", title: "t", archetype: "report", html, css: "", now });
    store.createPage({ ownerSub: "a", title: "t", archetype: "report", html, css: "", now });
    store.deletePage({ pageId: p1.id, ownerSub: "a", now });

    let err: unknown;
    try {
      store.createPage({ ownerSub: "a", title: "t", archetype: "report", html, css: "", now });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).code).toBe("QUOTA_WRITE_BUDGET_EXCEEDED");
    expect((err as StoreError).statusCode).toBe(429);

    // another account is not affected, and the budget returns once the window has passed
    expect(() => store.createPage({ ownerSub: "b", title: "t", archetype: "report", html, css: "", now })).not.toThrow();
    expect(() =>
      store.createPage({ ownerSub: "a", title: "t", archetype: "report", html, css: "", now: now + 25 * 3_600_000 })
    ).not.toThrow();
  });

  it("counts image uploads and content updates against the budget", () => {
    const { store } = makeStore({ MAX_WRITE_BYTES_PER_ACCOUNT_PER_WINDOW: "300" });
    const page = store.createPage({ ownerSub: "a", title: "t", archetype: "report", html: "<p>a</p>", css: "" });
    store.addAsset({ pageId: page.id, ownerSub: "a", filename: "a.png", mimeType: "image/png", width: 1, height: 1, data: PNG_1x1 });
    store.updatePage({ pageId: page.id, ownerSub: "a", html: "<p>" + "z".repeat(100) + "</p>" });
    expect(() => store.updatePage({ pageId: page.id, ownerSub: "a", html: "<p>" + "z".repeat(200) + "</p>" })).toThrow(
      /write budget/
    );
    // a TTL-only update writes no content and is not counted
    expect(() => store.updatePage({ pageId: page.id, ownerSub: "a", ttlDays: 3 })).not.toThrow();
  });

  it("refuses writes past total storage capacity with 507", () => {
    const { store } = makeStore({ MAX_TOTAL_STORED_BYTES: "2000" });
    store.createPage({ ownerSub: "a", title: "t", archetype: "report", html: "<p>" + "q".repeat(1500) + "</p>", css: "" });
    let err: unknown;
    try {
      store.createPage({ ownerSub: "b", title: "t", archetype: "report", html: "<p>" + "q".repeat(600) + "</p>", css: "" });
    } catch (e) {
      err = e;
    }
    expect((err as StoreError).code).toBe("STORAGE_CAPACITY_EXCEEDED");
    expect((err as StoreError).statusCode).toBe(507);
  });

  it("emits a storage alert line once stored bytes pass the alert ratio", () => {
    const { store, config } = makeStore({ MAX_TOTAL_STORED_BYTES: "1000", STORAGE_ALERT_RATIO: "0.5" });
    store.createPage({ ownerSub: "a", title: "t", archetype: "report", html: "<p>" + "w".repeat(600) + "</p>", css: "" });
    const lines: string[] = [];
    const report = runSweep(store, config, undefined, (l) => lines.push(l));
    expect(report.storageAlert).toBe(true);
    expect(lines.map((l) => JSON.parse(l).event)).toEqual(["pages_sweep", "pages_storage_alert"]);
  });
});
