// Every request the Gaia field makes (loader.ts): its index, its nodes' stars, and the Gaia
// DR3 ids of the nodes whose stars it hides or names. In development they go to the octree
// the dev server serves (FIELD_BASE); hosted, the same paths will go wherever the octree is.
//
// Kept outside React state, as the field's status is (status.ts). A flight makes hundreds of
// requests, and only what shows them re-renders, at most every REFRESH_MS.

export type FieldRequestKind = "index" | "nodes" | "ids" | "dr3";

export interface FieldRequest {
  /** The path asked for, as the loader asked for it. */
  path: string;
  kind: FieldRequestKind;
  /** When it started, ms (performance.now()). */
  started: number;
  /** How long it took, ms; null while in flight. */
  ms: number | null;
  /** Bytes received. */
  bytes: number;
  status: "pending" | "done" | "aborted" | "failed";
}

export interface FieldRequestTotals {
  /** Every request started. */
  requests: number;
  done: number;
  /** Given up by the loader, its node no longer wanted. */
  aborted: number;
  failed: number;
  inFlight: number;
  bytes: number;
  byKind: Record<FieldRequestKind, number>;
}

export interface FieldRequestSnapshot {
  totals: FieldRequestTotals;
  /** The latest RECENT requests, oldest first. */
  recent: readonly FieldRequest[];
}

/** Requests kept for the list. */
const RECENT = 120;
/** How often, at most, what shows the log re-renders, ms. */
const REFRESH_MS = 250;

export class FieldRequestLog {
  private readonly totals: FieldRequestTotals = {
    requests: 0,
    done: 0,
    aborted: 0,
    failed: 0,
    inFlight: 0,
    bytes: 0,
    byKind: { index: 0, nodes: 0, ids: 0, dr3: 0 },
  };
  private recent: FieldRequest[] = [];
  private snapshot: FieldRequestSnapshot = { totals: { ...this.totals }, recent: [] };
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** A request starting; end() it when it settles. */
  start(path: string, kind: FieldRequestKind): FieldRequest {
    const entry: FieldRequest = {
      path,
      kind,
      started: performance.now(),
      ms: null,
      bytes: 0,
      status: "pending",
    };
    this.totals.requests++;
    this.totals.inFlight++;
    this.totals.byKind[kind]++;
    this.recent.push(entry);
    if (this.recent.length > RECENT) this.recent = this.recent.slice(-RECENT);
    this.changed();
    return entry;
  }

  end(entry: FieldRequest, status: "done" | "aborted" | "failed", bytes = 0) {
    if (entry.status !== "pending") return;
    entry.status = status;
    entry.ms = performance.now() - entry.started;
    entry.bytes = bytes;
    this.totals.inFlight--;
    this.totals[status]++;
    this.totals.bytes += bytes;
    this.changed();
  }

  get = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private changed() {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      // A new snapshot, with copies of the entries, so what read the last one sees it change.
      this.snapshot = {
        totals: { ...this.totals, byKind: { ...this.totals.byKind } },
        recent: this.recent.map((r) => ({ ...r })),
      };
      for (const listener of this.listeners) listener();
    }, REFRESH_MS);
  }
}
