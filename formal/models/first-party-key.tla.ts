// A revoked first-party key is refused once the time an isolate keeps it has passed, though
// lookups overlap and answer in any order: FirstPartyKeys.lookup(), split at its await.
// @models api/src/v1/keys.ts FirstPartyKeys FIRST_PARTY_TTL_MS
// @control COUNTS_FROM_THE_REQUEST=false breaks aRevokedKeyIsRefusedAfterTheTtl
const COUNTS_FROM_THE_REQUEST = true; // until: now + ttlMs, `now` from before the database read

const TTL = 3; // FIRST_PARTY_TTL_MS, 60 s
interface Row {
  revoked: boolean;
}

let now = 0;
let revokedAt: number | null = null;
let kept: { row: Row; until: number } | null = null;
/** Lookups the database has answered, not yet kept. */
let reading: { at: number; row: Row }[] = [];
let acceptedLate = false;

export function timePasses(): void {
  if (now < 9) now = now + 1;
}
export function revoke(): void {
  if (revokedAt === null) revokedAt = now;
}
export function request(): void {
  if (kept !== null && kept.until > now) {
    if (revokedAt !== null && now - revokedAt > TTL) acceptedLate = true;
    return;
  }
  if (reading.length >= 2) return; // bound: two lookups at once
  reading = [...reading, { at: now, row: { revoked: revokedAt !== null } }];
}
export function keeps(i: 0 | 1): void {
  if (i >= reading.length) return;
  const { at, row } = reading[i];
  reading = reading.filter((_, j) => j !== i);
  kept = row.revoked ? null : { row, until: (COUNTS_FROM_THE_REQUEST ? at : now) + TTL };
}

export function aRevokedKeyIsRefusedAfterTheTtl(): boolean {
  return !acceptedLate;
}
