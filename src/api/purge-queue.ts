// PA-SEC-07: outbound edge-cache purges are coalesced and paced.
//
// Cloudflare limits single-file purges per account (Free: 800 URLs/s, at most 100 URLs per request) and every
// API token to 1,200 API requests per 5 minutes; past that ceiling every call of the token is refused for 5 minutes
// (https://developers.cloudflare.com/cache/how-to/purge-cache/, https://developers.cloudflare.com/support/troubleshooting/http-status-codes/4xx-client-error/error-429/).
// One call per share/revoke would let a burst of rotations spend that budget. The queue merges URLs from
// concurrent requests into calls of at most `maxUrlsPerCall` URLs and keeps calls at least `minIntervalMs` apart.

export type PurgeOutcome = "purged" | "failed" | "pending";

export interface PurgeQueueOptions {
  /** Sends one batch; resolves true when the edge accepted it. */
  send: (urls: string[]) => Promise<boolean>;
  maxUrlsPerCall?: number;
  minIntervalMs?: number;
  /** How long a request waits to join a batch before the batch is sent. */
  gatherMs?: number;
  /** Most URLs held; beyond it new URLs are dropped and counted (the origin already refuses revoked content). */
  maxQueuedUrls?: number;
  now?: () => number;
  onDropped?: (count: number) => void;
}

interface Waiter {
  urls: Set<string>;
  resolve: (outcome: Exclude<PurgeOutcome, "pending">) => void;
  failed: boolean;
}

export class PurgeQueue {
  private readonly pending = new Set<string>();
  private readonly waiters: Waiter[] = [];
  private timer: NodeJS.Timeout | null = null;
  private sending = false;
  private lastSendAt = -Infinity;
  private readonly maxUrlsPerCall: number;
  private readonly minIntervalMs: number;
  private readonly gatherMs: number;
  private readonly maxQueuedUrls: number;
  private readonly now: () => number;
  calls = 0;

  constructor(private readonly opts: PurgeQueueOptions) {
    this.maxUrlsPerCall = opts.maxUrlsPerCall ?? 100;
    this.minIntervalMs = opts.minIntervalMs ?? 2000;
    this.gatherMs = opts.gatherMs ?? 50;
    this.maxQueuedUrls = opts.maxQueuedUrls ?? 10_000;
    this.now = opts.now ?? Date.now;
  }

  /** Queues URLs; the promise settles when all of them were sent (or failed), or "pending" after waitMs. */
  enqueue(urls: string[], waitMs = 6000): Promise<PurgeOutcome> {
    const own = new Set<string>();
    let dropped = 0;
    for (const u of urls) {
      if (this.pending.has(u)) {
        own.add(u);
      } else if (this.pending.size < this.maxQueuedUrls) {
        this.pending.add(u);
        own.add(u);
      } else {
        dropped++;
      }
    }
    if (dropped > 0) this.opts.onDropped?.(dropped);
    if (own.size === 0) return Promise.resolve(dropped > 0 ? "failed" : "purged");

    const settled = new Promise<Exclude<PurgeOutcome, "pending">>((resolve) => {
      this.waiters.push({ urls: own, resolve, failed: dropped > 0 });
    });
    this.schedule();
    if (waitMs <= 0) return Promise.resolve("pending");
    return Promise.race([
      settled,
      new Promise<PurgeOutcome>((resolve) => {
        const t = setTimeout(() => resolve("pending"), waitMs);
        t.unref?.();
      })
    ]);
  }

  queuedUrls(): number {
    return this.pending.size;
  }

  private schedule(): void {
    if (this.timer || this.sending || this.pending.size === 0) return;
    const wait = Math.max(this.gatherMs, this.lastSendAt + this.minIntervalMs - this.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, wait);
  }

  private async flush(): Promise<void> {
    if (this.sending || this.pending.size === 0) return;
    this.sending = true;
    const batch = [...this.pending].slice(0, this.maxUrlsPerCall);
    for (const u of batch) this.pending.delete(u);
    this.lastSendAt = this.now();
    this.calls++;
    let ok = false;
    try {
      ok = await this.opts.send(batch);
    } catch {
      ok = false;
    }
    this.sending = false;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i]!;
      for (const u of batch) {
        if (w.urls.delete(u) && !ok) w.failed = true;
      }
      if (w.urls.size === 0) {
        this.waiters.splice(i, 1);
        w.resolve(w.failed ? "failed" : "purged");
      }
    }
    this.schedule();
  }
}
