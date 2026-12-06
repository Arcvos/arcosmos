// The Gaia field's requests (field/requests.ts), where the page lists its API calls: a live
// count on the calls button, and a tab of the calls sheet with the totals and the latest
// requests. Each reads the log itself, so a flight re-renders these alone, not the app.
import { useSyncExternalStore } from "react";
import { cn } from "cn";
import type { FieldRequest, FieldRequestLog } from "./field/requests";

function useLog(log: FieldRequestLog) {
  return useSyncExternalStore(log.subscribe, log.get, log.get);
}

const number = (n: number) => n.toLocaleString("en-US");

function bytes(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} kB`;
  return `${n} B`;
}

/** After the API calls' count: how many requests the field has made, so far. */
export function FieldRequestCount({ log }: { log: FieldRequestLog }) {
  const { totals } = useLog(log);
  if (!totals.requests) return null;
  return (
    <span
      className="font-mono text-[10px] text-muted-foreground/80"
      title="Gaia field requests: octree files fetched as the camera moves"
    >
      + {number(totals.requests)} Gaia
    </span>
  );
}

const STATUS: Record<FieldRequest["status"], string> = {
  pending: "text-nebula-soft",
  done: "text-muted-foreground",
  aborted: "text-muted-foreground/60 line-through",
  failed: "text-destructive",
};

/** The calls sheet's tab for the field: what it fetches, how much, and the latest requests. */
export function FieldRequestsView({ log, base }: { log: FieldRequestLog; base: string }) {
  const { totals, recent } = useLog(log);
  const facts: [string, string][] = [
    ["Requests", number(totals.requests)],
    ["Received", bytes(totals.bytes)],
    ["In flight", number(totals.inFlight)],
    ["Cancelled", number(totals.aborted)],
    ["Failed", number(totals.failed)],
    ["Node files", number(totals.byKind.nodes)],
    ...(totals.byKind.dr3
      ? ([["DR3 id files", number(totals.byKind.dr3)]] as [string, string][])
      : []),
    ["Id files", number(totals.byKind.ids)],
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        The Gaia field isn&rsquo;t drawn from API calls but from an octree of static files, fetched
        as the camera moves: <code className="font-mono">index.json</code> once, then{" "}
        <code className="font-mono">nodes/&lt;key&gt;.bin</code>, 20 bytes per star, the brightest
        nodes in view first, and <code className="font-mono">ids/&lt;key&gt;.bin</code>, each
        star&rsquo;s Gaia source_id, for the nodes whose stars the map names. The map hides its own
        stars by Gaia DR3 id: in a DR4 octree, from{" "}
        <code className="font-mono">dr3/&lt;key&gt;.bin</code>, each star&rsquo;s DR3 counterpart,
        else from its ids. A node no longer wanted is cancelled. They&rsquo;re served at{" "}
        <code className="font-mono">{base}</code>: in development from the directory{" "}
        <code className="font-mono">GAIA_OCTREE_DIR</code> names, and in production from a public
        bucket, through Cloudflare&rsquo;s cache, where each build keeps its own path.
      </p>
      <dl className="grid grid-cols-4 gap-x-4 gap-y-2 sm:grid-cols-7">
        {facts.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd className="font-mono text-sm tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        The latest {recent.length.toLocaleString("en-US")}, newest first
      </p>
      <ol className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-void p-2 font-mono text-[11px] leading-5">
        {[...recent].reverse().map((r) => (
          <li
            key={`${r.path}:${r.started}`}
            className={cn("flex items-baseline gap-3 px-1", STATUS[r.status])}
          >
            <span className="w-14 shrink-0">{r.status === "pending" ? "…" : r.status}</span>
            <span className="min-w-0 flex-1 truncate text-foreground/85">
              {r.path.startsWith(`${base}/`) ? r.path.slice(base.length + 1) : r.path}
            </span>
            <span className="w-16 shrink-0 text-right tabular-nums">
              {r.status === "done" ? bytes(r.bytes) : ""}
            </span>
            <span className="w-14 shrink-0 text-right tabular-nums">
              {r.ms === null ? "" : `${Math.round(r.ms)} ms`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
