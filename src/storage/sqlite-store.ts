import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppConfig } from "../config.js";
import type { AllowedRasterMime } from "./raster.js";

export type PageVisibility = "private" | "unlisted";
export type PageArchetype = "dashboard" | "report" | "infographic" | "prototype" | "custom";
export type PageStatus = "active" | "revoked" | "deleted";

export interface PageRecord {
  id: string;
  ownerSub: string;
  title: string;
  archetype: PageArchetype;
  html: string;
  css: string;
  htmlBytes: number;
  cssBytes: number;
  visibility: PageVisibility;
  shareToken: string | null;
  shortCode: string | null;
  revocationEpoch: number;
  revision: number;
  status: PageStatus;
  createdAt: number;
  updatedAt: number;
  permanent: boolean;
  viewCount: number;
  expiresAt: number | null;
  revokedAt: number | null;
}

export interface AccountSettingsRecord {
  ownerSub: string;
  customFooterText: string | null;
  customFooterUrl: string | null;
  updatedAt: number;
}

export interface AssetRecord {
  id: string;
  pageId: string;
  ownerSub: string;
  filename: string;
  mimeType: AllowedRasterMime;
  sizeBytes: number;
  width: number;
  height: number;
  sha256: string;
  storageRelpath: string;
  createdAt: number;
}

export interface RevocationEventRecord {
  id: number;
  pageId: string;
  ownerSub: string;
  oldEpoch: number;
  newEpoch: number;
  reason: string;
  createdAt: number;
}

export class StoreError extends Error {
  constructor(
    public readonly statusCode: 400 | 403 | 404 | 409 | 413 | 429 | 507,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "StoreError";
  }
}

export const SHORT_CODE_LENGTH = 8;
export const SHORT_CODE_REGEX = /^[0-9a-zA-Z]{8}$/;
const BASE62_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BASE62_UNBIASED_MAX = 248; // 62 * 4 = 248 <= 256 for unbiased rejection sampling

// 8-char reserved words (lowercased) that must never be issued as page short codes
const RESERVED_SHORT_CODES = new Set([
  "accounts",
  "archives",
  "articles",
  "branding",
  "callback",
  "checkout",
  "comments",
  "contacts",
  "customer",
  "declined",
  "download",
  "endpoint",
  "examples",
  "explorer",
  "feedback",
  "internal",
  "investor",
  "invoices",
  "launcher",
  "licenses",
  "manifest",
  "messages",
  "metadata",
  "notfound",
  "operator",
  "overview",
  "packages",
  "pagesapi",
  "partners",
  "password",
  "payments",
  "platform",
  "policies",
  "presskit",
  "products",
  "profiles",
  "projects",
  "provider",
  "redirect",
  "register",
  "registry",
  "releases",
  "renderer",
  "research",
  "security",
  "services",
  "sessions",
  "settings",
  "sponsors",
  "template",
  "terminal",
  "training",
  "tutorial",
  "upgrades",
  "versions",
  "webhooks"
]);

export function generateBase62ShortCode(length = SHORT_CODE_LENGTH): string {
  const chars: string[] = [];
  while (chars.length < length) {
    const buf = crypto.randomBytes(length * 2);
    for (let i = 0; i < buf.length && chars.length < length; i++) {
      const b = buf[i]!;
      if (b < BASE62_UNBIASED_MAX) {
        chars.push(BASE62_ALPHABET[b % 62]!);
      }
    }
  }
  return chars.join("");
}

function generateOpaqueId(prefix: string, bytes: number): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString("base64url")}`;
}

function mapPageRow(row: Record<string, unknown>): PageRecord {
  return {
    id: String(row.id),
    ownerSub: String(row.owner_sub),
    title: String(row.title),
    archetype: String(row.archetype) as PageArchetype,
    html: String(row.html),
    css: String(row.css),
    htmlBytes: Number(row.html_bytes),
    cssBytes: Number(row.css_bytes),
    visibility: String(row.visibility) as PageVisibility,
    shareToken: row.share_token === null || row.share_token === undefined ? null : String(row.share_token),
    shortCode: row.short_code === null || row.short_code === undefined ? null : String(row.short_code),
    revocationEpoch: Number(row.revocation_epoch),
    revision: Number(row.revision),
    status: String(row.status) as PageStatus,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    permanent: Boolean(Number(row.permanent ?? 0)),
    viewCount: Number(row.view_count ?? 0),
    expiresAt: Boolean(Number(row.permanent ?? 0)) ? null : Number(row.expires_at),
    revokedAt: row.revoked_at === null ? null : Number(row.revoked_at)
  };
}

function mapAssetRow(row: Record<string, unknown>): AssetRecord {
  return {
    id: String(row.id),
    pageId: String(row.page_id),
    ownerSub: String(row.owner_sub),
    filename: String(row.filename),
    mimeType: String(row.mime_type) as AllowedRasterMime,
    sizeBytes: Number(row.size_bytes),
    width: Number(row.width),
    height: Number(row.height),
    sha256: String(row.sha256),
    storageRelpath: String(row.storage_relpath),
    createdAt: Number(row.created_at)
  };
}

export class PagesStore {
  private readonly db: DatabaseSync;
  private readonly blobsDir: string;
  private readonly dbPath: string;

  constructor(private readonly config: AppConfig) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    this.blobsDir = path.join(config.dataDir, "blobs");
    fs.mkdirSync(this.blobsDir, { recursive: true });
    this.dbPath = path.join(config.dataDir, "pages-arcana.db");
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA secure_delete = ON;

      CREATE TABLE IF NOT EXISTS pages (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        title TEXT NOT NULL,
        archetype TEXT NOT NULL DEFAULT 'custom',
        html TEXT NOT NULL,
        css TEXT NOT NULL DEFAULT '',
        html_bytes INTEGER NOT NULL,
        css_bytes INTEGER NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted')),
        share_token TEXT UNIQUE,
        short_code TEXT,
        revocation_epoch INTEGER NOT NULL DEFAULT 1,
        revision INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'deleted')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        permanent INTEGER NOT NULL DEFAULT 0,
        view_count INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_pages_owner ON pages(owner_sub, status, expires_at);
      CREATE INDEX IF NOT EXISTS idx_pages_share_token ON pages(share_token);

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        owner_sub TEXT NOT NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        storage_relpath TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(page_id, filename)
      );

      CREATE INDEX IF NOT EXISTS idx_assets_page ON assets(page_id);

      CREATE TABLE IF NOT EXISTS revocation_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        page_id TEXT NOT NULL,
        owner_sub TEXT NOT NULL,
        old_epoch INTEGER NOT NULL,
        new_epoch INTEGER NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_revocations_page ON revocation_events(page_id, created_at);

      -- PA-SEC-05: bytes written per account, for the rolling write budget
      CREATE TABLE IF NOT EXISTS write_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_sub TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_write_ledger_owner ON write_ledger(owner_sub, created_at);

      -- PA-18: paid account cabinet settings (custom footer)
      CREATE TABLE IF NOT EXISTS account_settings (
        owner_sub TEXT PRIMARY KEY,
        custom_footer_text TEXT,
        custom_footer_url TEXT,
        updated_at INTEGER NOT NULL
      );
    `);

    this.ensureShortCodeMigration();
    this.ensureRetentionMigration();
    this.backfillMissingShortCodes();
  }

  private ensureShortCodeMigration(): void {
    const columns = this.db.prepare(`PRAGMA table_info(pages)`).all() as Array<{ name: string }>;
    const hasShortCode = columns.some((c) => c.name === "short_code");
    if (!hasShortCode) {
      this.db.exec(`ALTER TABLE pages ADD COLUMN short_code TEXT`);
    }
    this.db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_pages_short_code ON pages(short_code) WHERE short_code IS NOT NULL`
    );
  }

  private ensureRetentionMigration(): void {
    const columns = this.db.prepare(`PRAGMA table_info(pages)`).all() as Array<{ name: string }>;
    const hasPermanent = columns.some((c) => c.name === "permanent");
    if (!hasPermanent) {
      this.db.exec(`ALTER TABLE pages ADD COLUMN permanent INTEGER NOT NULL DEFAULT 0`);
    }
    const hasViewCount = columns.some((c) => c.name === "view_count");
    if (!hasViewCount) {
      this.db.exec(`ALTER TABLE pages ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0`);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
    this.makeInternalPagesPermanentOnce();
  }

  /**
   * PA-19/PA-27: the pages an account already has become permanent when the account is made internal,
   * once per account. A finite term the owner chooses after that survives every restart.
   */
  private makeInternalPagesPermanentOnce(now = Date.now()): void {
    const subjects = this.config.permanentRetentionSubjects;
    if (subjects.length === 0) return;
    const perDatabase = "pa19_permanent_retention_backfill"; // the earlier form, once for the whole database
    const perAccount = "pa27_permanent_retention_per_account";
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS retention_backfills (
          owner_sub TEXT PRIMARY KEY,
          applied_at INTEGER NOT NULL
        );
      `);
      const applied = this.db.prepare(`SELECT 1 FROM schema_migrations WHERE name = ?`);
      const markMigration = this.db.prepare(`INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)`);
      const markAccount = this.db.prepare(`INSERT OR IGNORE INTO retention_backfills (owner_sub, applied_at) VALUES (?, ?)`);
      if (!applied.get(perAccount)) {
        // The earlier form did not record its accounts. Pilot accounts were internal when it ran.
        if (applied.get(perDatabase)) {
          for (const sub of this.config.pilotAllowedSubjects) markAccount.run(sub, now);
        }
        markMigration.run(perAccount, now);
      }
      const promote = this.db.prepare(
        `UPDATE pages SET permanent = 1 WHERE owner_sub = ? AND status != 'deleted' AND permanent = 0 AND expires_at > ?`
      );
      for (const sub of subjects) {
        if (markAccount.run(sub, now).changes > 0) promote.run(sub, now);
      }
      markMigration.run(perDatabase, now); // so that an older version does not start its own backfill
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  incrementViewCount(pageId: string): void {
    this.db.prepare(`UPDATE pages SET view_count = view_count + 1 WHERE id = ?`).run(pageId);
  }

  getAccountSettings(ownerSub: string): AccountSettingsRecord | null {
    const row = this.db
      .prepare(`SELECT owner_sub, custom_footer_text, custom_footer_url, updated_at FROM account_settings WHERE owner_sub = ?`)
      .get(ownerSub) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      ownerSub: String(row.owner_sub),
      customFooterText: row.custom_footer_text === null ? null : String(row.custom_footer_text),
      customFooterUrl: row.custom_footer_url === null ? null : String(row.custom_footer_url),
      updatedAt: Number(row.updated_at)
    };
  }

  upsertAccountSettings(input: {
    ownerSub: string;
    customFooterText: string | null;
    customFooterUrl: string | null;
    now?: number;
  }): AccountSettingsRecord {
    const now = input.now ?? Date.now();
    this.db
      .prepare(
        `INSERT INTO account_settings (owner_sub, custom_footer_text, custom_footer_url, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(owner_sub) DO UPDATE SET
           custom_footer_text = excluded.custom_footer_text,
           custom_footer_url = excluded.custom_footer_url,
           updated_at = excluded.updated_at`
      )
      .run(input.ownerSub, input.customFooterText, input.customFooterUrl, now);
    return this.getAccountSettings(input.ownerSub)!;
  }

  private generateUniqueShortCode(): string {
    const checkStmt = this.db.prepare(`SELECT 1 FROM pages WHERE short_code = ?`);
    for (let attempt = 0; attempt < 32; attempt++) {
      const candidate = generateBase62ShortCode(SHORT_CODE_LENGTH);
      if (RESERVED_SHORT_CODES.has(candidate.toLowerCase())) {
        continue;
      }
      const exists = checkStmt.get(candidate);
      if (!exists) {
        return candidate;
      }
    }
    throw new Error("Failed to allocate unique 8-char base62 short_code after 32 attempts");
  }

  private backfillMissingShortCodes(): void {
    const rows = this.db
      .prepare(
        `SELECT id FROM pages
         WHERE visibility = 'unlisted' AND status = 'active' AND (short_code IS NULL OR short_code = '')`
      )
      .all() as Array<{ id: string }>;
    if (rows.length === 0) return;
    const updateStmt = this.db.prepare(`UPDATE pages SET short_code = ? WHERE id = ?`);
    for (const row of rows) {
      const code = this.generateUniqueShortCode();
      updateStmt.run(code, row.id);
    }
  }

  close(): void {
    this.db.close();
  }

  /** PA-SEC-05: refuse a write that would exceed the account's rolling byte budget or the total capacity. */
  private assertWriteAllowed(ownerSub: string, bytes: number, freedBytes: number, now: number): void {
    const windowStart = now - this.config.writeBudgetWindowHours * 3_600_000;
    const used = this.db
      .prepare(`SELECT COALESCE(SUM(bytes), 0) AS b FROM write_ledger WHERE owner_sub = ? AND created_at > ?`)
      .get(ownerSub, windowStart) as { b: number };
    if (Number(used.b) + bytes > this.config.maxWriteBytesPerAccountPerWindow) {
      throw new StoreError(
        429,
        "QUOTA_WRITE_BUDGET_EXCEEDED",
        `Account write budget (${this.config.maxWriteBytesPerAccountPerWindow} bytes per ${this.config.writeBudgetWindowHours} h) exceeded`
      );
    }
    if (this.totalStoredBytes() - freedBytes + bytes > this.config.maxTotalStoredBytes) {
      throw new StoreError(507, "STORAGE_CAPACITY_EXCEEDED", "Pages Arcana storage capacity reached; try again later");
    }
  }

  private recordWrite(ownerSub: string, bytes: number, now: number): void {
    this.db
      .prepare(`INSERT INTO write_ledger (owner_sub, bytes, created_at) VALUES (?, ?, ?)`)
      .run(ownerSub, bytes, now);
  }

  /** Bytes held for pages that are not deleted, plus every stored image. */
  totalStoredBytes(): number {
    const pages = this.db
      .prepare(`SELECT COALESCE(SUM(html_bytes + css_bytes + length(CAST(title AS BLOB))), 0) AS b FROM pages WHERE status != 'deleted'`)
      .get() as { b: number };
    const assets = this.db.prepare(`SELECT COALESCE(SUM(size_bytes), 0) AS b FROM assets`).get() as { b: number };
    return Number(pages.b) + Number(assets.b);
  }

  /**
   * Turn a page into a tombstone: content blanked, images removed, sharing cleared, epoch bumped.
   * Only id, owner, epoch, status and timestamps remain. With secure_delete on, SQLite overwrites the freed content.
   */
  private tombstone(page: PageRecord, reason: "page_deleted" | "page_expired", now: number): number {
    const oldEpoch = page.revocationEpoch;
    const newEpoch = oldEpoch + 1;
    const assets = this.listAssetsForPage(page.id);

    this.db
      .prepare(
        `UPDATE pages
         SET status = 'deleted', visibility = 'private', share_token = NULL, short_code = NULL,
             title = '', html = '', css = '', html_bytes = 0, css_bytes = 0,
             revocation_epoch = ?, revoked_at = ?, updated_at = ?
         WHERE id = ? AND owner_sub = ?`
      )
      .run(newEpoch, now, now, page.id, page.ownerSub);

    this.db.prepare(`DELETE FROM assets WHERE page_id = ?`).run(page.id);

    this.db
      .prepare(
        `INSERT INTO revocation_events (page_id, owner_sub, old_epoch, new_epoch, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(page.id, page.ownerSub, oldEpoch, newEpoch, reason, now);

    for (const a of assets) {
      const full = path.join(this.blobsDir, a.storageRelpath);
      if (fs.existsSync(full)) fs.unlinkSync(full);
    }
    const pageDir = path.join(this.blobsDir, page.id);
    if (fs.existsSync(pageDir)) fs.rmSync(pageDir, { recursive: true, force: true });
    return oldEpoch;
  }

  /**
   * PA-SEC-05 sweeper. Tombstones pages expired for longer than the grace period, blanks any deleted row that
   * still holds content (rows deleted before this fix), and prunes the write ledger outside its window.
   */
  sweep(now = Date.now()): {
    expiredTombstoned: string[];
    deletedContentPurged: number;
    ledgerRowsPruned: number;
  } {
    const cutoff = now - this.config.expiredPageGraceDays * 86_400_000;
    const expired = this.db
      .prepare(`SELECT * FROM pages WHERE status != 'deleted' AND permanent = 0 AND expires_at <= ?`)
      .all(cutoff) as Record<string, unknown>[];
    const expiredTombstoned: string[] = [];
    for (const row of expired) {
      const page = mapPageRow(row);
      this.tombstone(page, "page_expired", now);
      expiredTombstoned.push(page.id);
    }
    const purged = this.db
      .prepare(
        `UPDATE pages SET title = '', html = '', css = '', html_bytes = 0, css_bytes = 0
         WHERE status = 'deleted' AND (title != '' OR html != '' OR css != '')`
      )
      .run();
    const pruned = this.db
      .prepare(`DELETE FROM write_ledger WHERE created_at <= ?`)
      .run(now - this.config.writeBudgetWindowHours * 3_600_000);
    this.checkpointWal();
    return {
      expiredTombstoned,
      deletedContentPurged: Number(purged.changes),
      ledgerRowsPruned: Number(pruned.changes)
    };
  }

  countActivePagesForOwner(ownerSub: string, now = Date.now()): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM pages
         WHERE owner_sub = ? AND status = 'active' AND (permanent = 1 OR expires_at > ?)`
      )
      .get(ownerSub, now) as { cnt: number };
    return Number(row.cnt);
  }

  createPage(input: {
    ownerSub: string;
    title: string;
    archetype: PageArchetype;
    html: string;
    css: string;
    ttlDays?: number;
    permanent?: boolean;
    maxHtmlBytes?: number;
    maxActivePages?: number;
    now?: number;
  }): PageRecord {
    const now = input.now ?? Date.now();
    const htmlBytes = Buffer.byteLength(input.html, "utf8");
    const cssBytes = Buffer.byteLength(input.css, "utf8");

    const htmlLimit = input.maxHtmlBytes ?? this.config.maxHtmlBytes;
    if (htmlBytes > htmlLimit) {
      throw new StoreError(
        413,
        "QUOTA_HTML_TOO_LARGE",
        `HTML size (${htmlBytes} bytes) exceeds limit (${htmlLimit} bytes)`
      );
    }
    if (cssBytes > this.config.maxCssBytes) {
      throw new StoreError(
        413,
        "QUOTA_CSS_TOO_LARGE",
        `CSS size (${cssBytes} bytes) exceeds pilot limit (${this.config.maxCssBytes} bytes)`
      );
    }

    const activeCount = this.countActivePagesForOwner(input.ownerSub, now);
    const activeLimit = input.maxActivePages ?? this.config.maxActivePagesPerAccount;
    if (activeCount >= activeLimit) {
      throw new StoreError(
        429,
        "QUOTA_ACTIVE_PAGES_EXCEEDED",
        `Account reached its active page limit (${activeLimit})`
      );
    }

    const permanent = Boolean(input.permanent);
    let expiresAt = now + this.config.defaultTtlDays * 86_400_000;
    if (!permanent) {
      const ttlDays = input.ttlDays ?? this.config.defaultTtlDays;
      if (ttlDays < 1 || ttlDays > this.config.maxTtlDays) {
        throw new StoreError(
          400,
          "INVALID_TTL_DAYS",
          `TTL must be between 1 and ${this.config.maxTtlDays} days`
        );
      }
      expiresAt = now + ttlDays * 86_400_000;
    }

    const writtenBytes = htmlBytes + cssBytes + Buffer.byteLength(input.title, "utf8");
    this.assertWriteAllowed(input.ownerSub, writtenBytes, 0, now);

    const id = generateOpaqueId("pg", 18);

    // Private by default: share_token and short_code are always NULL on creation
    this.db
      .prepare(
        `INSERT INTO pages (
          id, owner_sub, title, archetype, html, css, html_bytes, css_bytes,
          visibility, share_token, short_code, revocation_epoch, revision, status,
          created_at, updated_at, permanent, expires_at, revoked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'private', NULL, NULL, 1, 1, 'active', ?, ?, ?, ?, NULL)`
      )
      .run(
        id,
        input.ownerSub,
        input.title,
        input.archetype,
        input.html,
        input.css,
        htmlBytes,
        cssBytes,
        now,
        now,
        permanent ? 1 : 0,
        expiresAt
      );
    this.recordWrite(input.ownerSub, writtenBytes, now);

    return this.getPageById(id)!;
  }

  getPageById(pageId: string): PageRecord | null {
    const row = this.db.prepare(`SELECT * FROM pages WHERE id = ?`).get(pageId) as
      | Record<string, unknown>
      | undefined;
    return row ? mapPageRow(row) : null;
  }

  getPageForOwner(pageId: string, ownerSub: string): PageRecord {
    const page = this.getPageById(pageId);
    if (!page || page.status === "deleted") {
      throw new StoreError(404, "PAGE_NOT_FOUND", "Page not found");
    }
    if (page.ownerSub !== ownerSub) {
      throw new StoreError(403, "PAGE_FORBIDDEN", "Access denied to another account's page");
    }
    return page;
  }

  getActivePageByShortCode(shortCode: string, now = Date.now()): PageRecord | null {
    if (!SHORT_CODE_REGEX.test(shortCode)) return null;
    const row = this.db
      .prepare(
        `SELECT * FROM pages
         WHERE short_code = ? AND visibility = 'unlisted' AND status = 'active' AND (permanent = 1 OR expires_at > ?)`
      )
      .get(shortCode, now) as Record<string, unknown> | undefined;
    return row ? mapPageRow(row) : null;
  }

  getActivePageByShareToken(shareToken: string, now = Date.now()): PageRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM pages
         WHERE (share_token = ? OR short_code = ?) AND visibility = 'unlisted' AND status = 'active' AND (permanent = 1 OR expires_at > ?)`
      )
      .get(shareToken, shareToken, now) as Record<string, unknown> | undefined;
    return row ? mapPageRow(row) : null;
  }

  listPagesForOwner(ownerSub: string): PageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM pages
         WHERE owner_sub = ? AND status != 'deleted'
         ORDER BY updated_at DESC`
      )
      .all(ownerSub) as Record<string, unknown>[];
    return rows.map(mapPageRow);
  }

  updatePage(input: {
    pageId: string;
    ownerSub: string;
    title?: string;
    archetype?: PageArchetype;
    html?: string;
    css?: string;
    ttlDays?: number;
    permanent?: boolean;
    maxHtmlBytes?: number;
    now?: number;
  }): PageRecord {
    const now = input.now ?? Date.now();
    const existing = this.getPageForOwner(input.pageId, input.ownerSub);

    const nextHtml = input.html ?? existing.html;
    const nextCss = input.css ?? existing.css;
    const nextTitle = input.title ?? existing.title;
    const nextArchetype = input.archetype ?? existing.archetype;

    const htmlBytes = Buffer.byteLength(nextHtml, "utf8");
    const cssBytes = Buffer.byteLength(nextCss, "utf8");

    const htmlLimit = input.maxHtmlBytes ?? this.config.maxHtmlBytes;
    if (htmlBytes > htmlLimit) {
      throw new StoreError(
        413,
        "QUOTA_HTML_TOO_LARGE",
        `HTML size (${htmlBytes} bytes) exceeds limit (${htmlLimit} bytes)`
      );
    }
    if (cssBytes > this.config.maxCssBytes) {
      throw new StoreError(
        413,
        "QUOTA_CSS_TOO_LARGE",
        `CSS size (${cssBytes} bytes) exceeds pilot limit (${this.config.maxCssBytes} bytes)`
      );
    }

    const nextPermanent = input.permanent !== undefined ? Boolean(input.permanent) : existing.permanent;
    let nextExpiresAt = existing.expiresAt ?? now + this.config.defaultTtlDays * 86_400_000;
    if (!nextPermanent && input.ttlDays !== undefined) {
      if (input.ttlDays < 1 || input.ttlDays > this.config.maxTtlDays) {
        throw new StoreError(
          400,
          "INVALID_TTL_DAYS",
          `TTL must be between 1 and ${this.config.maxTtlDays} days`
        );
      }
      nextExpiresAt = now + input.ttlDays * 86_400_000;
    }

    const contentChanged = input.html !== undefined || input.css !== undefined || input.title !== undefined;
    const writtenBytes = contentChanged ? htmlBytes + cssBytes + Buffer.byteLength(nextTitle, "utf8") : 0;
    if (writtenBytes > 0) {
      const freedBytes = existing.htmlBytes + existing.cssBytes + Buffer.byteLength(existing.title, "utf8");
      this.assertWriteAllowed(existing.ownerSub, writtenBytes, freedBytes, now);
    }

    this.db
      .prepare(
        `UPDATE pages
         SET title = ?, archetype = ?, html = ?, css = ?, html_bytes = ?, css_bytes = ?,
             revision = revision + 1, updated_at = ?, permanent = ?, expires_at = ?
         WHERE id = ? AND owner_sub = ?`
      )
      .run(
        nextTitle,
        nextArchetype,
        nextHtml,
        nextCss,
        htmlBytes,
        cssBytes,
        now,
        nextPermanent ? 1 : 0,
        nextExpiresAt,
        existing.id,
        existing.ownerSub
      );
    if (writtenBytes > 0) this.recordWrite(existing.ownerSub, writtenBytes, now);

    return this.getPageById(existing.id)!;
  }

  setSharing(input: {
    pageId: string;
    ownerSub: string;
    visibility: PageVisibility;
    rotateToken?: boolean;
    ttlDays?: number;
    permanent?: boolean;
    now?: number;
  }): { page: PageRecord; revokedEpochFrom: number | null } {
    const now = input.now ?? Date.now();
    const existing = this.getPageForOwner(input.pageId, input.ownerSub);

    const nextPermanent = input.permanent !== undefined ? Boolean(input.permanent) : existing.permanent;
    let nextExpiresAt = existing.expiresAt ?? now + this.config.defaultTtlDays * 86_400_000;
    if (!nextPermanent && input.ttlDays !== undefined) {
      if (input.ttlDays < 1 || input.ttlDays > this.config.maxTtlDays) {
        throw new StoreError(
          400,
          "INVALID_TTL_DAYS",
          `TTL must be between 1 and ${this.config.maxTtlDays} days`
        );
      }
      nextExpiresAt = now + input.ttlDays * 86_400_000;
    }

    if (input.visibility === "private") {
      const oldEpoch = existing.revocationEpoch;
      const newEpoch = oldEpoch + 1;
      this.db
        .prepare(
          `UPDATE pages
           SET visibility = 'private', share_token = NULL, short_code = NULL, revocation_epoch = ?,
               updated_at = ?, expires_at = ?, revoked_at = ?
           WHERE id = ? AND owner_sub = ?`
        )
        .run(newEpoch, now, nextExpiresAt, now, existing.id, existing.ownerSub);

      this.db
        .prepare(
          `INSERT INTO revocation_events (page_id, owner_sub, old_epoch, new_epoch, reason, created_at)
           VALUES (?, ?, ?, ?, 'visibility_private', ?)`
        )
        .run(existing.id, existing.ownerSub, oldEpoch, newEpoch, now);

      return { page: this.getPageById(existing.id)!, revokedEpochFrom: oldEpoch };
    }

    // visibility === "unlisted"
    const needNewToken = !existing.shareToken || Boolean(input.rotateToken);
    const nextToken = needNewToken ? generateOpaqueId("sh", 24) : existing.shareToken!;
    const needNewShortCode = !existing.shortCode || Boolean(input.rotateToken);
    const nextShortCode = needNewShortCode ? this.generateUniqueShortCode() : existing.shortCode!;
    const oldEpoch = existing.revocationEpoch;
    const nextEpoch = input.rotateToken ? oldEpoch + 1 : oldEpoch;

    this.db
      .prepare(
        `UPDATE pages
         SET visibility = 'unlisted', share_token = ?, short_code = ?, revocation_epoch = ?,
             status = 'active', updated_at = ?, permanent = ?, expires_at = ?
         WHERE id = ? AND owner_sub = ?`
      )
      .run(nextToken, nextShortCode, nextEpoch, now, nextPermanent ? 1 : 0, nextExpiresAt, existing.id, existing.ownerSub);

    if (input.rotateToken) {
      this.db
        .prepare(
          `INSERT INTO revocation_events (page_id, owner_sub, old_epoch, new_epoch, reason, created_at)
           VALUES (?, ?, ?, ?, 'token_rotated', ?)`
        )
        .run(existing.id, existing.ownerSub, oldEpoch, nextEpoch, now);
    }

    return {
      page: this.getPageById(existing.id)!,
      revokedEpochFrom: input.rotateToken ? oldEpoch : null
    };
  }

  revokePage(input: {
    pageId: string;
    ownerSub: string;
    now?: number;
  }): { page: PageRecord; event: RevocationEventRecord } {
    const now = input.now ?? Date.now();
    const existing = this.getPageForOwner(input.pageId, input.ownerSub);
    const oldEpoch = existing.revocationEpoch;
    const newEpoch = oldEpoch + 1;

    this.db
      .prepare(
        `UPDATE pages
         SET visibility = 'private', share_token = NULL, short_code = NULL, revocation_epoch = ?,
             revoked_at = ?, updated_at = ?
         WHERE id = ? AND owner_sub = ?`
      )
      .run(newEpoch, now, now, existing.id, existing.ownerSub);

    const res = this.db
      .prepare(
        `INSERT INTO revocation_events (page_id, owner_sub, old_epoch, new_epoch, reason, created_at)
         VALUES (?, ?, ?, ?, 'manual_revoke', ?)`
      )
      .run(existing.id, existing.ownerSub, oldEpoch, newEpoch, now);

    return {
      page: this.getPageById(existing.id)!,
      event: {
        id: Number(res.lastInsertRowid),
        pageId: existing.id,
        ownerSub: existing.ownerSub,
        oldEpoch,
        newEpoch,
        reason: "manual_revoke",
        createdAt: now
      }
    };
  }

  deletePage(input: { pageId: string; ownerSub: string; now?: number }): { oldEpoch: number } {
    const now = input.now ?? Date.now();
    const existing = this.getPageForOwner(input.pageId, input.ownerSub);
    // PA-SEC-05: delete removes the content, not only the visibility.
    const oldEpoch = this.tombstone(existing, "page_deleted", now);
    this.checkpointWal();
    return { oldEpoch };
  }

  /** Copies committed frames into the database and truncates the WAL, so freed content leaves no old frames on disk. */
  checkpointWal(): void {
    this.db.exec(`PRAGMA wal_checkpoint(TRUNCATE)`);
  }

  /**
   * Rewrites the database when it holds free pages. secure_delete zeroes pages freed from now on; this removes
   * content freed before it was enabled. Returns the free page count found.
   */
  compactFreePages(): number {
    const row = this.db.prepare(`PRAGMA freelist_count`).get() as { freelist_count: number };
    const free = Number(row.freelist_count);
    if (free > 0) {
      this.db.exec(`VACUUM`);
      this.checkpointWal();
    }
    return free;
  }

  addAsset(input: {
    pageId: string;
    ownerSub: string;
    filename: string;
    mimeType: AllowedRasterMime;
    width: number;
    height: number;
    data: Buffer;
    now?: number;
  }): AssetRecord {
    const now = input.now ?? Date.now();
    const page = this.getPageForOwner(input.pageId, input.ownerSub);

    const currentAssets = this.listAssetsForPage(page.id);
    const replacing = currentAssets.find((a) => a.filename === input.filename);

    const nextCount = replacing ? currentAssets.length : currentAssets.length + 1;
    if (nextCount > this.config.maxAssetsPerPage) {
      throw new StoreError(
        413,
        "QUOTA_ASSETS_COUNT_EXCEEDED",
        `Asset count (${nextCount}) exceeds pilot limit (${this.config.maxAssetsPerPage} raster images per page)`
      );
    }

    const existingTotalBytes = currentAssets.reduce(
      (sum, a) => sum + (replacing && a.id === replacing.id ? 0 : a.sizeBytes),
      0
    );
    const nextTotalBytes = existingTotalBytes + input.data.length;
    if (nextTotalBytes > this.config.maxAssetsTotalBytes) {
      throw new StoreError(
        413,
        "QUOTA_ASSETS_BYTES_EXCEEDED",
        `Total asset size (${nextTotalBytes} bytes) exceeds pilot limit (${this.config.maxAssetsTotalBytes} bytes per page)`
      );
    }

    this.assertWriteAllowed(page.ownerSub, input.data.length, replacing ? replacing.sizeBytes : 0, now);

    const id = generateOpaqueId("as", 16);
    const sha256 = crypto.createHash("sha256").update(input.data).digest("hex");
    const relpath = path.join(page.id, `${id}.bin`);
    const absPath = path.join(this.blobsDir, relpath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, input.data);
    fs.renameSync(tmpPath, absPath);

    if (replacing) {
      this.db.prepare(`DELETE FROM assets WHERE id = ?`).run(replacing.id);
      const oldFull = path.join(this.blobsDir, replacing.storageRelpath);
      if (fs.existsSync(oldFull)) fs.unlinkSync(oldFull);
    }

    this.db
      .prepare(
        `INSERT INTO assets (
          id, page_id, owner_sub, filename, mime_type, size_bytes,
          width, height, sha256, storage_relpath, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        page.id,
        page.ownerSub,
        input.filename,
        input.mimeType,
        input.data.length,
        input.width,
        input.height,
        sha256,
        relpath,
        now
      );

    this.db
      .prepare(`UPDATE pages SET revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(now, page.id);
    this.recordWrite(page.ownerSub, input.data.length, now);

    return this.getAssetById(id)!;
  }

  listAssetsForPage(pageId: string): AssetRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM assets WHERE page_id = ? ORDER BY created_at ASC`)
      .all(pageId) as Record<string, unknown>[];
    return rows.map(mapAssetRow);
  }

  getAssetById(assetId: string): AssetRecord | null {
    const row = this.db.prepare(`SELECT * FROM assets WHERE id = ?`).get(assetId) as
      | Record<string, unknown>
      | undefined;
    return row ? mapAssetRow(row) : null;
  }

  readAssetBlob(asset: AssetRecord): Buffer | null {
    const full = path.join(this.blobsDir, asset.storageRelpath);
    if (!fs.existsSync(full)) return null;
    return fs.readFileSync(full);
  }

  deleteAsset(input: { pageId: string; assetId: string; ownerSub: string; now?: number }): void {
    const now = input.now ?? Date.now();
    const page = this.getPageForOwner(input.pageId, input.ownerSub);
    const asset = this.getAssetById(input.assetId);
    if (!asset || asset.pageId !== page.id) {
      throw new StoreError(404, "ASSET_NOT_FOUND", "Asset not found");
    }
    this.db.prepare(`DELETE FROM assets WHERE id = ?`).run(asset.id);
    const full = path.join(this.blobsDir, asset.storageRelpath);
    if (fs.existsSync(full)) fs.unlinkSync(full);
    this.db
      .prepare(`UPDATE pages SET revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(now, page.id);
  }

  storageStats(): {
    activePages: number;
    unlistedPages: number;
    totalAssets: number;
    totalAssetBytes: number;
    revocationEvents: number;
    sqliteFileBytes: number;
    totalStoredBytes: number;
    storageCapacityRatio: number;
  } {
    const now = Date.now();
    const active = this.db
      .prepare(`SELECT COUNT(*) AS c FROM pages WHERE status = 'active' AND expires_at > ?`)
      .get(now) as { c: number };
    const unlisted = this.db
      .prepare(
        `SELECT COUNT(*) AS c FROM pages WHERE status = 'active' AND visibility = 'unlisted' AND expires_at > ?`
      )
      .get(now) as { c: number };
    const assets = this.db
      .prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(size_bytes), 0) AS b FROM assets`)
      .get() as { c: number; b: number };
    const rev = this.db
      .prepare(`SELECT COUNT(*) AS c FROM revocation_events`)
      .get() as { c: number };
    const dbSize = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;

    return {
      activePages: Number(active.c),
      unlistedPages: Number(unlisted.c),
      totalAssets: Number(assets.c),
      totalAssetBytes: Number(assets.b),
      revocationEvents: Number(rev.c),
      sqliteFileBytes: dbSize,
      totalStoredBytes: this.totalStoredBytes(),
      storageCapacityRatio: Number((this.totalStoredBytes() / this.config.maxTotalStoredBytes).toFixed(4))
    };
  }
}
