import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
});
