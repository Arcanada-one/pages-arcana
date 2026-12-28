import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadConfig } from "../src/config.js";
import { PagesStore } from "../src/storage/sqlite-store.js";

describe("PA-19 retention backfill migration (F2)", () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    while (tmpDirs.length > 0) {
      const dir = tmpDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("backfills existing internal-owner pages once and preserves explicit permanent=false across restarts", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-retention-"));
    tmpDirs.push(tmpDir);

    // 1. Seed a legacy DB before permanentRetentionSubjects is enabled (no migration recorded yet).
    const baseConfig = loadConfig({
      DATA_DIR: tmpDir,
      PERMANENT_RETENTION_SUBJECTS: ""
    });
    const seedStore = new PagesStore(baseConfig);
    const legacyPage = seedStore.createPage({
      ownerSub: "internal-owner",
      title: "Legacy Internal Report",
      archetype: "report",
      html: "<h1>Legacy</h1>",
      css: "",
      permanent: false
    });
    expect(legacyPage.permanent).toBe(false);
    seedStore.close();

    // 2. First startup with PERMANENT_RETENTION_SUBJECTS enabled: backfill runs once and promotes legacyPage.
    const retentionConfig = loadConfig({
      DATA_DIR: tmpDir,
      PERMANENT_RETENTION_SUBJECTS: "internal-owner"
    });
    const migratedStore = new PagesStore(retentionConfig);
    expect(migratedStore.getPageById(legacyPage.id)?.permanent).toBe(true);

    // 3. Internal owner explicitly creates a non-permanent page (permanent: false).
    const ephemeralPage = migratedStore.createPage({
      ownerSub: "internal-owner",
      title: "Temporary Internal Draft",
      archetype: "report",
      html: "<h1>Draft</h1>",
      css: "",
      permanent: false
    });
    expect(ephemeralPage.permanent).toBe(false);
    migratedStore.close();

    // 4. Subsequent restart must NOT overwrite permanent=false back to true.
    const restartedStore = new PagesStore(retentionConfig);
    expect(restartedStore.getPageById(legacyPage.id)?.permanent).toBe(true);
    expect(restartedStore.getPageById(ephemeralPage.id)?.permanent).toBe(false);
    restartedStore.close();
  });

  function open(dir: string, env: NodeJS.ProcessEnv): PagesStore {
    return new PagesStore(loadConfig({ DATA_DIR: dir, ...env }));
  }

  function addPage(store: PagesStore, ownerSub: string, extra: { ttlDays?: number; now?: number } = {}) {
    return store.createPage({ ownerSub, title: "T", archetype: "report", html: "<p>x</p>", css: "", permanent: false, ...extra });
  }

  /** The state a database is in after the earlier form ran: its own mark, no list of accounts. */
  function asEarlierVersionLeftIt(dir: string): void {
    const db = new DatabaseSync(path.join(dir, "pages-arcana.db"));
    db.exec("DROP TABLE IF EXISTS retention_backfills; DELETE FROM schema_migrations;");
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES ('pa19_permanent_retention_backfill', 1)").run();
    db.close();
  }

  function permanentInFile(dir: string, pageId: string): number | undefined {
    const db = new DatabaseSync(path.join(dir, "pages-arcana.db"), { readOnly: true });
    const row = db.prepare("SELECT permanent FROM pages WHERE id = ?").get(pageId) as { permanent: number } | undefined;
    db.close();
    return row?.permanent;
  }

  function freshDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-arcana-retention-"));
    tmpDirs.push(dir);
    return dir;
  }

  it("moves the pages of an account made internal after the earlier backfill, and only those", () => {
    const dir = freshDir();
    const seed = open(dir, { PILOT_ALLOWED_SUBJECTS: "pilot" });
    const own = addPage(seed, "new-internal", { ttlDays: 30 });
    const gone = addPage(seed, "new-internal", { ttlDays: 1, now: Date.now() - 3 * 86_400_000 });
    const deleted = addPage(seed, "new-internal", { ttlDays: 30 });
    seed.deletePage({ pageId: deleted.id, ownerSub: "new-internal" });
    const chosenByPilot = addPage(seed, "pilot", { ttlDays: 5 });
    const free = addPage(seed, "free", { ttlDays: 5 });
    seed.close();
    asEarlierVersionLeftIt(dir);

    const env = { PILOT_ALLOWED_SUBJECTS: "pilot", PERMANENT_RETENTION_SUBJECTS: "new-internal" };
    const store = open(dir, env);
    expect(store.getPageById(own.id)).toMatchObject({ permanent: true, expiresAt: null });
    expect(store.getPageById(gone.id)?.permanent).toBe(false); // an expired page does not come back
    expect(permanentInFile(dir, deleted.id)).toBe(0);
    expect(store.getPageById(chosenByPilot.id)?.permanent).toBe(false);
    expect(store.getPageById(free.id)?.permanent).toBe(false);
    // the owner chooses a finite term afterwards
    store.updatePage({ pageId: own.id, ownerSub: "new-internal", permanent: false, ttlDays: 3 });
    store.close();

    const again = open(dir, env);
    expect(again.getPageById(own.id)?.permanent).toBe(false);
    again.close();

    // Only the pilots of the earlier run are taken as done; one who joins later is moved.
    const later = open(dir, { ...env, PILOT_ALLOWED_SUBJECTS: "pilot,free" });
    expect(later.getPageById(free.id)?.permanent).toBe(true);
    expect(later.getPageById(chosenByPilot.id)?.permanent).toBe(false);
    later.close();
  });

  it("does it for each account at the time it joins, also without any list before", () => {
    const dir = freshDir();
    const seed = open(dir, {});
    const a = addPage(seed, "a");
    const b = addPage(seed, "b");
    seed.close();

    const first = open(dir, { PERMANENT_RETENTION_SUBJECTS: "a" });
    expect(first.getPageById(a.id)?.permanent).toBe(true);
    expect(first.getPageById(b.id)?.permanent).toBe(false);
    first.close();

    const second = open(dir, { PERMANENT_RETENTION_SUBJECTS: "a,b" });
    expect(second.getPageById(b.id)?.permanent).toBe(true);
    second.close();

    // An older version looks for this mark and must find it.
    const db = new DatabaseSync(path.join(dir, "pages-arcana.db"));
    expect(db.prepare("SELECT 1 AS x FROM schema_migrations WHERE name = 'pa19_permanent_retention_backfill'").get()).toBeDefined();
    db.close();
  });
});
