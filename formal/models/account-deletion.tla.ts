// Nobody can be charged for an account that is gone: once it is deleted, its Stripe customer has
// no subscription running, and no checkout open that could start one, however the person's tabs
// buy, pay and delete at once.
//
// Making a checkout and deleting the account each lock the account's row before they ask Stripe
// anything. Deleting closes the checkouts still open, then reads the subscriptions, and deletes
// only where none is running. One set to end with its period it ends at once, last thing before
// the commit. The person can pay an open checkout, or set a subscription to end and resume it in
// Stripe's billing portal, at any moment: neither takes a lock here.
//
// So a deletion that fails at its commit leaves the account kept and its plan ended. That is
// allowed: nobody pays for nothing.
//
// Not here: a subscription of another customer, made in Stripe's dashboard and never linked.
//
// @models api/src/account/deletion.ts deleteRows refuseWhileCharged closeCheckouts cancelNow
// @models api/src/billing/index.ts already_subscribed subscriptionsOf
// @control CHECKOUT_LOCKS=false breaks nobodyPaysForNothing
// @control CLOSES_CHECKOUTS=false breaks nobodyPaysForNothing
// @control CLOSES_BEFORE_READING=false breaks nobodyPaysForNothing
// @control ENDS_PLANS=false breaks nobodyPaysForNothing
/** /billing/checkout holds the account's row from its last look at it until the checkout is made. */
const CHECKOUT_LOCKS = true;
/** Deleting closes the customer's open checkouts. */
const CLOSES_CHECKOUTS = true;
/** It closes them before it reads the subscriptions, so one paid in between is seen. */
const CLOSES_BEFORE_READING = true;
/** It ends a subscription that is set to end. */
const ENDS_PLANS = true;

let deleted = false;
/** The account's row, locked by a checkout's request or by the deletion. */
let lock: "checkout" | "deletion" | null = null;
/** Stripe's: a checkout open to be paid, and a subscription it started. */
let open = false;
let subscription: "none" | "running" | "ending" = "none";
/** /billing/checkout: it has seen the account, then holds it and has seen no subscription. */
let checkout: "none" | "seen" | "clear" = "none";
/** Deleting: holding the row, after each of its two questions to Stripe, and with the plan ended. */
let deletion: "none" | "locked" | "one" | "two" | "ended" = "none";
let saw: "none" | "running" | "ending" = "none";

export function asksForCheckout(): void {
  if (checkout === "none" && !deleted) checkout = "seen";
}
export function looksForSubscriptions(): void {
  if (checkout !== "seen") return;
  if (CHECKOUT_LOCKS) {
    if (lock !== null) return;
    if (deleted) {
      checkout = "none"; // the row is gone: refused
      return;
    }
  }
  if (subscription !== "none") {
    checkout = "none"; // already_subscribed
    return;
  }
  if (CHECKOUT_LOCKS) lock = "checkout";
  checkout = "clear";
}
export function makesCheckout(): void {
  if (checkout !== "clear") return;
  open = true;
  checkout = "none";
  if (lock === "checkout") lock = null;
}

/** The person pays, in Stripe's own page. */
export function pays(): void {
  if (!open) return;
  open = false;
  subscription = "running";
}
/** In the billing portal, which knows nothing of the account: set to end, or resumed. */
export function setsToEnd(): void {
  if (subscription === "running") subscription = "ending";
}
export function resumes(): void {
  if (subscription === "ending") subscription = "running";
}
/** Its period is over. */
export function ends(): void {
  if (subscription === "ending") subscription = "none";
}

export function startsDeleting(): void {
  if (deletion !== "none" || deleted || lock !== null) return;
  lock = "deletion";
  deletion = "locked";
}
const closes = () => {
  if (CLOSES_CHECKOUTS) open = false;
};
export function asksStripeFirst(): void {
  if (deletion !== "locked") return;
  if (CLOSES_BEFORE_READING) closes();
  else saw = subscription;
  deletion = "one";
}
export function asksStripeNext(): void {
  if (deletion !== "one") return;
  if (CLOSES_BEFORE_READING) saw = subscription;
  else closes();
  deletion = "two";
}
const over = () => {
  saw = "none";
  deletion = "none";
  lock = null;
};
export function refuses(): void {
  if (deletion === "two" && saw === "running") over();
}
/** Ends the plan it saw, whatever the portal has made of it since. */
export function endsPlan(): void {
  if (deletion !== "two" || saw === "running") return;
  if (saw === "ending" && ENDS_PLANS) subscription = "none";
  deletion = "ended";
}
/** Stripe refuses to end it, or can't be reached: everything is undone. */
export function stripeRefuses(): void {
  if (deletion === "two" && saw === "ending") over();
}
export function commits(): void {
  if (deletion !== "ended") return;
  deleted = true;
  over();
}
/** The commit fails, with the plan already ended. */
export function failsToCommit(): void {
  if (deletion === "ended") over();
}

export function nobodyPaysForNothing(): boolean {
  return !deleted || (!open && subscription === "none");
}
