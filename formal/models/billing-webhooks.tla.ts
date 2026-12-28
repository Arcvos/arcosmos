// Once Stripe stops sending, the database holds what Stripe holds, whatever order its events
// arrive in, though some are sent twice, some fail and are sent again, and two are handled at
// once: the webhook locks the account, then reads the customer's subscriptions from Stripe.
// @models api/src/billing/sync.ts syncCustomer settlePlan
// @models api/src/billing/webhook.ts stripeWebhook handleEvent stripe_events
// @control READS_INSIDE_THE_LOCK=false breaks quietMeansCurrent
// @control READS_STRIPE=false breaks quietMeansCurrent
//
// Stripe's state is a number, raised by each change to a subscription, and each change sends
// one event carrying the number as it was then (the event's data.object). A handler takes a
// delivery, locks the account's row, reads Stripe, writes what it read and commits. A delivery
// Stripe hears no 200 for (a failure, or a reply lost) is sent again.
const READS_INSIDE_THE_LOCK = true; // syncCustomer: `for update`, then subscriptionsOf
const READS_STRIPE = true; // subscriptionsOf, never the event's own copy

const CHANGES = 2;
type H = 0 | 1;
type Slot = 0 | 1 | 2;
// taken: a delivery in hand. seen: read Stripe, lock not yet held (only when reading first).
// locked: holding the lock, nothing read. ready: holding the lock, something read.
type Step = "idle" | "taken" | "seen" | "locked" | "ready";

let stripe = 0;
let stored = 0; // billing_subscriptions, and the plan settled from them
let pending: number[] = []; // deliveries on their way, by the event each carries
let handled: boolean[] = [false, false, false]; // stripe_events, by event
let resent = 0;
let lock: H | null = null;
let step: Step[] = ["idle", "idle"];
let event: number[] = [0, 0];
let read: number[] = [0, 0];

const setStep = (h: H, s: Step) => (step = step.map((x, i) => (i === h ? s : x)));
const setAt = (list: number[], h: H, v: number) => list.map((x, i) => (i === h ? v : x));
const release = (h: H) => {
  if (lock === h) lock = null;
};

/** A subscription changes in Stripe: a checkout, a renewal, a cancellation in the portal. */
export function changes(): void {
  if (stripe === CHANGES) return;
  stripe = stripe + 1;
  pending = [...pending, stripe];
}

/** @fair Stripe delivers one of the events on their way, in no order. One already handled is answered at once. */
export function delivers(h: H, slot: Slot): void {
  if (step[h] !== "idle" || slot >= pending.length) return;
  const e = pending[slot];
  pending = pending.filter((_, i) => i !== slot);
  if (handled[e]) return;
  event = setAt(event, h, e);
  setStep(h, "taken");
}

/** @fair */
export function locks(h: H): void {
  const from: Step = READS_INSIDE_THE_LOCK ? "taken" : "seen";
  if (step[h] !== from || lock !== null) return;
  lock = h;
  setStep(h, READS_INSIDE_THE_LOCK ? "locked" : "ready");
}

/** @fair */
export function reads(h: H): void {
  const from: Step = READS_INSIDE_THE_LOCK ? "locked" : "taken";
  if (step[h] !== from) return;
  read = setAt(read, h, READS_STRIPE ? stripe : event[h]);
  setStep(h, READS_INSIDE_THE_LOCK ? "ready" : "seen");
}

/** @fair Writes what it read and commits; then records the event and answers. The answer may be lost. */
export function commits(h: H, answered: boolean): void {
  if (step[h] !== "ready") return;
  stored = read[h];
  release(h);
  handled = handled.map((x, i) => x || i === event[h]);
  if (!answered && resent < 2) {
    pending = [...pending, event[h]];
    resent = resent + 1;
  }
  setStep(h, "idle");
}

/** Stripe's API or the database fails before the commit: a 500, and Stripe sends it again. */
export function fails(h: H): void {
  if (step[h] === "idle" || resent === 2) return;
  release(h);
  pending = [...pending, event[h]];
  resent = resent + 1;
  setStep(h, "idle");
}

/** @constraint */
export function bounded(): boolean {
  return pending.length <= 3;
}

export function quietMeansCurrent(): boolean {
  const quiet = pending.length === 0 && step.every((s) => s === "idle");
  return !quiet || stored === stripe;
}
