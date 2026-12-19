// Once an ingest has published, the API stops serving the answers it kept before, even if the
// process is then killed: the cache's version, and releases.publishing().
// @models api/src/v1/cache.ts changedAt finished_at skipped
// @models ingest/src/arcosmos_ingest/releases.py publishing finish_run
// @models ingest/src/arcosmos_ingest/pipeline.py _publish publishing
// @control DATED_WITH_THE_PUBLISH=false breaks oldAnswersRetireOnceTheIngestEnds
//
// Only finish_run() dated a run, after its housekeeping. One killed in between left the old
// answers in the cache for up to 7 days.
const DATED_WITH_THE_PUBLISH = true; // publishing() writes finished_at in the same transaction

let published = false;
let process: "running" | "finished" | "killed" = "running";
/** What the cache keeps under the version from before the ingest, and under the next. */
let kept: { before: "old" | "new" | null; after: "old" | "new" | null } = { before: null, after: null };
let served: "old" | "new" | null = null;
let settled = false; // the version's recheck, the settling time and Hyperdrive have caught up

export function publish(): void {
  if (process === "running") published = true;
}
export function finishRun(): void {
  if (process === "running" && published) process = "finished";
}
/** Ctrl+C through pnpm on Windows ends Python before it can clean up. */
export function killed(): void {
  if (process === "running" && published) process = "killed";
}
export function timePasses(): void {
  if (process !== "running") settled = true;
}
export function request(): void {
  const moved = DATED_WITH_THE_PUBLISH ? published : process === "finished";
  const version = moved && settled ? "after" : "before";
  const hit = kept[version];
  const body = hit ?? (published ? "new" : "old");
  if (hit === null) kept = { ...kept, [version]: body };
  if (settled) served = body;
}

export function oldAnswersRetireOnceTheIngestEnds(): boolean {
  return served !== "old";
}
