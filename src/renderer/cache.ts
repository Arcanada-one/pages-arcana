import type { CachePurgeNotifier } from "../api/app.js";

export interface CachedRenderEntry {
  pageId: string;
  revocationEpoch: number;
  revision: number;
  etag: string;
  html: string;
  createdAt: number;
}

export class RenderCache implements CachePurgeNotifier {
  private readonly entries = new Map<string, CachedRenderEntry>();

  constructor(private readonly maxEntries = 500) {}

  makeKey(pageId: string, revocationEpoch: number, revision: number, mode: "unlisted" | "private"): string {
    return `${mode}:${pageId}:e${revocationEpoch}:r${revision}`;
  }

  get(key: string): CachedRenderEntry | null {
    const found = this.entries.get(key);
    if (!found) return null;
    // Refresh LRU recency
    this.entries.delete(key);
    this.entries.set(key, found);
    return found;
  }

  set(key: string, entry: CachedRenderEntry): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey) this.entries.delete(oldestKey);
    }
    this.entries.set(key, entry);
  }

  purgePage(pageId: string, _oldEpoch?: number): void {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.pageId === pageId) {
        this.entries.delete(key);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
