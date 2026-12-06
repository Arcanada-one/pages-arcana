export interface MetricsSnapshot {
  uptimeSeconds: number;
  counters: Record<string, number>;
  renderLatencyMs: {
    samples: number;
    p50: number | null;
    p95: number | null;
    p99: number | null;
    max: number | null;
  };
  processMemoryBytes: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
  };
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(3));
}

export class PilotMetrics {
  private readonly startedAt = Date.now();
  private readonly counters = new Map<string, number>();
  private readonly renderLatenciesMs: number[] = [];
  private readonly maxLatencySamples = 2000;

  inc(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  observeRenderLatency(ms: number): void {
    if (this.renderLatenciesMs.length >= this.maxLatencySamples) {
      this.renderLatenciesMs.shift();
    }
    this.renderLatenciesMs.push(ms);
  }

  snapshot(): MetricsSnapshot {
    const sorted = [...this.renderLatenciesMs].sort((a, b) => a - b);
    const mem = process.memoryUsage();
    const countersObj: Record<string, number> = {};
    for (const [k, v] of this.counters.entries()) {
      countersObj[k] = v;
    }

    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      counters: countersObj,
      renderLatencyMs: {
        samples: sorted.length,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        max: sorted.length > 0 ? Number(sorted[sorted.length - 1]!.toFixed(3)) : null
      },
      processMemoryBytes: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal
      }
    };
  }
}
