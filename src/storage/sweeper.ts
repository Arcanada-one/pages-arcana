import type { AppConfig } from "../config.js";
import type { PagesStore } from "./sqlite-store.js";

export interface SweepCachePurger {
  purgePage(pageId: string): void;
}

export interface SweepReport {
  at: string;
  expiredTombstoned: number;
  deletedContentPurged: number;
  ledgerRowsPruned: number;
  totalStoredBytes: number;
  storageCapacityRatio: number;
  storageAlert: boolean;
}

/**
 * PA-SEC-05: one sweep. Purges expired pages and leftover deleted content, drops their in-memory renders,
 * and raises a storage alert line when stored bytes pass the configured share of capacity.
 * The alert is a structured log line ("pages_storage_alert"); routing it to Ops Bot is the log pipeline's job.
 */
export function runSweep(
  store: PagesStore,
  config: AppConfig,
  cache?: SweepCachePurger,
  log: (line: string) => void = (l) => console.log(l),
  now = Date.now()
): SweepReport {
  const result = store.sweep(now);
  for (const id of result.expiredTombstoned) cache?.purgePage(id);
  const totalStoredBytes = store.totalStoredBytes();
  const storageCapacityRatio = totalStoredBytes / config.maxTotalStoredBytes;
  const report: SweepReport = {
    at: new Date(now).toISOString(),
    expiredTombstoned: result.expiredTombstoned.length,
    deletedContentPurged: result.deletedContentPurged,
    ledgerRowsPruned: result.ledgerRowsPruned,
    totalStoredBytes,
    storageCapacityRatio: Number(storageCapacityRatio.toFixed(4)),
    storageAlert: storageCapacityRatio >= config.storageAlertRatio
  };
  log(JSON.stringify({ event: "pages_sweep", ...report }));
  if (report.storageAlert) {
    log(
      JSON.stringify({
        event: "pages_storage_alert",
        level: "warn",
        totalStoredBytes,
        maxTotalStoredBytes: config.maxTotalStoredBytes,
        storageCapacityRatio: report.storageCapacityRatio
      })
    );
  }
  return report;
}

/** Runs a sweep at start-up and then every sweepIntervalMinutes. Returns a stop function. */
export function startSweeper(store: PagesStore, config: AppConfig, cache?: SweepCachePurger): () => void {
  const tick = () => {
    try {
      runSweep(store, config, cache);
    } catch (err) {
      console.error(JSON.stringify({ event: "pages_sweep_failed", error: String(err) }));
    }
  };
  try {
    const freePages = store.compactFreePages();
    console.log(JSON.stringify({ event: "pages_compact", at: new Date().toISOString(), freePagesFound: freePages }));
  } catch (err) {
    console.error(JSON.stringify({ event: "pages_compact_failed", error: String(err) }));
  }
  tick();
  const timer = setInterval(tick, config.sweepIntervalMinutes * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
