// The API's response cache never keeps an answer from before a change under the version that
// names it: dataVersion() keeps nothing for SETTLE_MS after the change, while Hyperdrive may
// still answer from before it.
// @models api/src/v1/cache.ts SETTLE_MS changedAt schema_migrations
// @models ingest/src/arcosmos_ingest/db.py clock_timestamp
// @models ingest/src/arcosmos_ingest/releases.py publishing clock_timestamp
// @control DATED_AT_ITS_END=false breaks theNewVersionHoldsOnlyNewAnswers
//
// now() in PostgreSQL is when the transaction began, so a migration of over 5 minutes was dated
// before its settling time had passed by the time anyone could see it.
//
// Time is in minutes. Hyperdrive answers from before a commit for about 75 s, taken as up to a
// minute later here.
const DATED_AT_ITS_END = true; // clock_timestamp(), the transaction's last write

const SETTLE = 5;
const STALE = 1;

let now = 0;
let began: number | null = null;
let committed: number | null = null;
let keptUnderNewVersion: "old" | "new" | null = null;

export function minutePasses(): void {
  if (now < 12) now = now + 1;
}
export function changeBegins(): void {
  if (began === null) began = now;
}
export function changeCommits(): void {
  if (began !== null && committed === null) committed = now;
}
/** A GET the cache may keep, after the version has moved. */
export function request(hyperdriveAnswersFromBefore: boolean): void {
  if (committed === null || began === null || keptUnderNewVersion !== null) return;
  if (hyperdriveAnswersFromBefore && now - committed > STALE) return; // no longer possible
  const changedAt = DATED_AT_ITS_END ? committed : began;
  if (now - changedAt < SETTLE) return; // nothing is kept
  keptUnderNewVersion = hyperdriveAnswersFromBefore ? "old" : "new";
}

export function theNewVersionHoldsOnlyNewAnswers(): boolean {
  return keptUnderNewVersion !== "old";
}
