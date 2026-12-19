// An app's live connection keeps the tokens it was given, however its sign-ins interleave with
// DELETE /api-keys/{id}, which forgets a revoked connection's: a statement at a time, on
// PostgreSQL's READ COMMITTED, for one person and one app.
// @models api/src/oauth.ts connectionFor
// @models api/src/v1/api-keys.ts forgetConnection revokeApiKeyRoute
// @models db/migrations/0023_oauth.sql api_keys_one_connection
// @control ONE_TRANSACTION=false breaks aLiveConnectionKeepsItsTokens
// @control ONLY_THE_FIRST_REVOKE_FORGETS=false breaks aLiveConnectionKeepsItsTokens
// @control THE_INDEX_WAITS=false breaks aLiveConnectionKeepsItsTokens
//
// Tokens name the person and the app, not the connection. So a slow or repeated DELETE of an
// old connection took the next one's.
//   DELETE:  update ... where revoked_at is null, which locks the row; delete the app's
//            tokens; commit.
//   sign-in: find an unrevoked connection, else insert one, which the partial unique index
//            makes wait for a transaction revoking the live one; then issue tokens.
const ONE_TRANSACTION = true; // the update isn't committed before the tokens are deleted
const ONLY_THE_FIRST_REVOKE_FORGETS = true; // a DELETE whose update matches no row does nothing
const THE_INDEX_WAITS = true; // api_keys_one_connection

type Step = "idle" | "insert" | "issue";

let revoked: boolean[] = []; // the committed api_keys rows, in the order they were made
let issued: boolean[] = []; // whether a connection was ever given tokens
let tokens: boolean[] = []; // whether those are still there
/** The DELETE under way: its row, whether its update is committed, and its tokens deleted. */
let deleting: { row: number; committed: boolean; deleted: boolean } | null = null;
let step: { 1: Step; 2: Step } = { 1: "idle", 2: "idle" }; // two code exchanges
let holds: { 1: number; 2: number } = { 1: -1, 2: -1 }; // the connection each one got

const beingRevoked = (row: number) => deleting !== null && !deleting.committed && deleting.row === row;

/** connectionFor(): find(). An uncommitted revocation isn't seen. */
export function find(p: 1 | 2): void {
  if (step[p] !== "idle") return;
  const found = revoked.indexOf(false);
  holds = { ...holds, [p]: found };
  step = { ...step, [p]: found >= 0 ? "issue" : "insert" };
}
/** connectionFor(): the insert, and find() again when the index refuses it. */
export function insert(p: 1 | 2): void {
  if (step[p] !== "insert") return;
  const found = revoked.indexOf(false);
  if (THE_INDEX_WAITS && found >= 0 && beingRevoked(found)) return; // waits for that transaction
  if (found >= 0 && !beingRevoked(found)) holds = { ...holds, [p]: found };
  else {
    if (revoked.length >= 3) return; // bound: three connections
    holds = { ...holds, [p]: revoked.length };
    revoked = [...revoked, false];
    issued = [...issued, false];
    tokens = [...tokens, false];
  }
  step = { ...step, [p]: "issue" };
}
/** Better Auth inserts the tokens, once the connection is there. */
export function issue(p: 1 | 2): void {
  if (step[p] !== "issue") return;
  issued = issued.map((x, j) => (j === holds[p] ? true : x));
  tokens = tokens.map((x, j) => (j === holds[p] ? true : x));
  step = { ...step, [p]: "idle" };
  holds = { ...holds, [p]: -1 };
}
/** DELETE's update. A row someone else is revoking is waited for. */
export function revoke(row: 0 | 1 | 2): void {
  if (row >= revoked.length || deleting !== null) return;
  if (revoked[row] && ONLY_THE_FIRST_REVOKE_FORGETS) return;
  deleting = { row, committed: !ONE_TRANSACTION, deleted: false };
  if (!ONE_TRANSACTION) revoked = revoked.map((r, j) => (j === row ? true : r));
}
/** forgetConnection(): the tokens there are, whichever connection they came with. */
export function forgetsTokens(): void {
  if (deleting === null || deleting.deleted) return;
  tokens = tokens.map(() => false);
  deleting = { ...deleting, deleted: true };
}
export function commits(): void {
  if (deleting === null || !deleting.deleted) return;
  const { row } = deleting;
  revoked = revoked.map((r, j) => (j === row ? true : r));
  deleting = null;
}

export function aLiveConnectionKeepsItsTokens(): boolean {
  return revoked.every((r, j) => r || beingRevoked(j) || !issued[j] || tokens[j]);
}
export function atMostOneConnectionIsLive(): boolean {
  return revoked.filter((r, j) => !r && !beingRevoked(j)).length <= 1;
}
