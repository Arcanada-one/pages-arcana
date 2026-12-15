export interface RateLimitVerdict {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-process sliding-window limiter. State is per process and starts empty after a restart; the edge (nginx /
 * Cloudflare) limits are the durable layer. Keys with no recent hits are pruned so memory stays bounded.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private callsSincePrune = 0;

  constructor(
    private readonly windowMs = 60_000,
    private readonly pruneEvery = 1000
  ) {}

  consume(key: string, limit: number, now = Date.now()): RateLimitVerdict {
    if (++this.callsSincePrune >= this.pruneEvery) this.prune(now);
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      retryAfterSeconds: 0
    };
  }

  /** Counts current hits without recording one. */
  peek(key: string, now = Date.now()): number {
    const cutoff = now - this.windowMs;
    return (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff).length;
  }

  prune(now = Date.now()): void {
    this.callsSincePrune = 0;
    const cutoff = now - this.windowMs;
    for (const [key, stamps] of this.buckets) {
      if (!stamps.some((ts) => ts > cutoff)) this.buckets.delete(key);
    }
  }

  size(): number {
    return this.buckets.size;
  }

  reset(): void {
    this.buckets.clear();
  }
}

export class RateLimitError extends Error {
  readonly statusCode = 429;
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds: number
  ) {
    super(message);
    this.name = "RateLimitError";
  }
}
