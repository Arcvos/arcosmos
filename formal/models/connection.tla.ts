// Revoking an app's connection against that app getting tokens: DELETE /api-keys/{id}, two code
// exchanges and a refresh, a statement at a time on PostgreSQL's READ COMMITTED, for one person
// and one app. A revocation wins over what is in flight, and never harms the next connection.
// @models api/src/oauth.ts connectionForCode refreshedConnection
// @models api/src/v1/api-keys.ts forgetConnection revokeKey
// @models db/migrations/0023_oauth.sql api_keys_one_connection
// @control ONE_TRANSACTION=false breaks aLiveConnectionIsAllowed
// @control ONLY_THE_FIRST_REVOKE_FORGETS=false breaks aLiveConnectionIsAllowed
// @control THE_CONSENT_IS_READ=false breaks aLiveConnectionIsAllowed
// @control THE_ACCOUNT_IS_HELD=false breaks aLiveConnectionIsAllowed
// @control TOKENS_ARE_DATED=false breaks aTokenWorksOnlyUnderItsConsent
//
// Tokens and consent name the person and the app, not the connection.
//   DELETE:   lock the account; update ... where revoked_at is null; delete the app's tokens and
//             the consent; commit.
//   exchange: date the tokens; lock the account; read the consent; find an unrevoked connection,
//             else insert one; commit. Better Auth then writes the refresh token.
//   refresh:  date the tokens; read the connection, the consent and the token together. Better
//             Auth then marks the token used, and writes the next, in two statements.
// Before 2026-12-29 neither read the consent, nor held the account: an exchange in flight made
// the connection again, and a refresh in flight left a token that worked once the person had
// connected the app again.
//
// Left out: a code outlives a revocation if it is written between its deletes and its commit.
// It then works only once the person allows the app again, for what they have just allowed.
const ONE_TRANSACTION = true; // the update isn't committed before the tokens are deleted
const ONLY_THE_FIRST_REVOKE_FORGETS = true; // a DELETE whose update matches no row does nothing
const THE_CONSENT_IS_READ = true; // before a connection is made
const THE_ACCOUNT_IS_HELD = true; // from before the consent is read until the connection is made
const TOKENS_ARE_DATED = true; // a token dated before the consent isn't refreshed

type Token = { row: number; dated: number; consent: number; there: boolean; doomed: boolean };
type Exchange = { step: "idle" | "dated" | "allowed" | "connected"; dated: number; consent: number; row: number };
const IDLE: Exchange = { step: "idle", dated: 0, consent: 0, row: -1 };

let consents = 0; // how many times the person has allowed the app, which is also the time
let consent = 0; // the one that stands, by its number; 0 when there is none
let revoked: boolean[] = []; // the committed api_keys rows, in the order they were made
let issued: boolean[] = []; // whether a connection was ever given tokens
let tokens: Token[] = [];
let exchange: { 1: Exchange; 2: Exchange } = { 1: IDLE, 2: IDLE };
let refreshing: { token: number; dated: number; rotated: boolean } | null = null;
/** The DELETE under way: its row, and how far it is. */
let deleting: { row: number; committed: boolean; forgot: boolean } | null = null;
let holder: 0 | 1 | 2 | 3 = 0; // who has the account's row: an exchange, or 3 for the DELETE

const works = (t: Token) =>
  t.there && consent > 0 && revoked.includes(false) && (!TOKENS_ARE_DATED || t.dated >= consent);

/** The consent page. */
export function allows(): void {
  if (consent !== 0 || consents >= 2) return; // bound: allowed twice
  consents = consents + 1;
  consent = consents;
}
export function exchangeStarts(p: 1 | 2): void {
  if (exchange[p].step !== "idle" || consents === 0) return;
  exchange = { ...exchange, [p]: { step: "dated", dated: consents, consent: 0, row: -1 } };
}
/** The lock, then the consent. An uncommitted revocation isn't seen, so its lock is waited for. */
export function exchangeReadsTheConsent(p: 1 | 2): void {
  if (exchange[p].step !== "dated" || (THE_ACCOUNT_IS_HELD && holder !== 0)) return;
  if (THE_CONSENT_IS_READ && consent === 0) {
    exchange = { ...exchange, [p]: IDLE }; // invalid_grant
    return;
  }
  if (THE_ACCOUNT_IS_HELD) holder = p;
  exchange = { ...exchange, [p]: { ...exchange[p], step: "allowed", consent } };
}
/** The unrevoked connection, or a new one, and commit. */
export function exchangeConnects(p: 1 | 2): void {
  if (exchange[p].step !== "allowed") return;
  const found = revoked.indexOf(false);
  if (found < 0 && revoked.length >= 2) return; // bound: two connections
  if (found < 0) {
    revoked = [...revoked, false];
    issued = [...issued, false];
  }
  exchange = { ...exchange, [p]: { ...exchange[p], step: "connected", row: found < 0 ? revoked.length - 1 : found } };
  if (holder === p) holder = 0;
}
export function exchangeWritesItsToken(p: 1 | 2): void {
  const { step, dated, row } = exchange[p];
  if (step !== "connected" || tokens.length >= 3) return; // bound: three tokens
  tokens = [...tokens, { row, dated, consent: exchange[p].consent, there: true, doomed: false }];
  issued = issued.map((x, j) => (j === row ? true : x));
  exchange = { ...exchange, [p]: IDLE };
}

export function refreshStarts(token: 0 | 1 | 2): void {
  if (refreshing !== null || token >= tokens.length || !works(tokens[token])) return;
  refreshing = { token, dated: consents, rotated: false };
}
export function refreshMarksItsToken(): void {
  if (refreshing === null || refreshing.rotated) return;
  const { token } = refreshing;
  if (tokens[token].doomed) return; // waits for the DELETE that has the row
  if (!tokens[token].there) {
    refreshing = null; // invalid_grant
    return;
  }
  tokens = tokens.map((t, j) => (j === token ? { ...t, there: false } : t));
  refreshing = { ...refreshing, rotated: true };
}
export function refreshWritesTheNext(): void {
  if (refreshing === null || !refreshing.rotated) return;
  const { token, dated } = refreshing;
  tokens = tokens.map((t, j) => (j === token ? { ...t, dated, there: true } : t)); // in its place
  refreshing = null;
}

/** revokeKey(): the lock and the update. */
export function revokes(row: 0 | 1): void {
  if (row >= revoked.length || deleting !== null || (THE_ACCOUNT_IS_HELD && holder !== 0)) return;
  if (revoked[row] && ONLY_THE_FIRST_REVOKE_FORGETS) return;
  deleting = { row, committed: !ONE_TRANSACTION, forgot: false };
  if (ONE_TRANSACTION) {
    if (THE_ACCOUNT_IS_HELD) holder = 3;
  } else revoked = revoked.map((r, j) => (j === row ? true : r));
}
/** forgetConnection(): the tokens there are, whichever connection they came with. */
export function forgets(): void {
  if (deleting === null || deleting.forgot) return;
  tokens = tokens.map((t) => (t.there ? { ...t, doomed: true } : t));
  deleting = { ...deleting, forgot: true };
}
export function commits(): void {
  if (deleting === null || !deleting.forgot) return;
  const { row } = deleting;
  revoked = revoked.map((r, j) => (j === row ? true : r));
  tokens = tokens.map((t) => (t.doomed ? { ...t, there: false, doomed: false } : t));
  consent = 0;
  deleting = null;
  if (holder === 3) holder = 0;
}

export function aLiveConnectionKeepsItsTokens(): boolean {
  return revoked.every((r, j) =>
    r || !issued[j] || tokens.some((t) => t.row === j && t.there) ||
    (refreshing !== null && refreshing.rotated && tokens[refreshing.token].row === j));
}
export function aLiveConnectionIsAllowed(): boolean {
  return consent !== 0 || !revoked.includes(false);
}
export function atMostOneConnectionIsLive(): boolean {
  return revoked.filter((r) => !r).length <= 1;
}
/** Once revoked, a token never works again, whatever the person allows later. */
export function aTokenWorksOnlyUnderItsConsent(): boolean {
  return tokens.every((t) => !works(t) || t.consent === consent);
}
