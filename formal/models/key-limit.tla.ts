// An account never holds more keys than its plan allows, though two are created at once:
// POST /api-keys locks the account's row, counts, inserts and commits.
// @models api/src/v1/api-keys.ts max_active_keys createApiKeyRoute
// @control LOCKS_THE_ACCOUNT=false breaks neverMoreKeysThanThePlanAllows
const LOCKS_THE_ACCOUNT = true; // select ... for update of a

const MAX = 2;
type Request = 0 | 1;
type Step = "idle" | "locked" | "counted";

let active = 1;
let lock: Request | null = null;
let step: Step[] = ["idle", "idle"];
let counted: number[] = [0, 0];

const set = (r: Request, s: Step) => (step = step.map((x, i) => (i === r ? s : x)));

export function locks(r: Request): void {
  if (step[r] !== "idle" || (LOCKS_THE_ACCOUNT && lock !== null)) return;
  lock = r;
  set(r, "locked");
}
export function counts(r: Request): void {
  if (step[r] !== "locked") return;
  counted = counted.map((x, i) => (i === r ? active : x));
  set(r, "counted");
}
export function insertsAndCommits(r: Request): void {
  if (step[r] !== "counted") return;
  if (counted[r] < MAX) active = active + 1;
  set(r, "idle");
  lock = null;
}
/** DELETE /api-keys/{id}, which doesn't take the lock. */
export function revokes(): void {
  if (active > 0) active = active - 1;
}

export function neverMoreKeysThanThePlanAllows(): boolean {
  return active <= MAX;
}
