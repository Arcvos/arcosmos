// Server functions for buying an API plan: the pricing page's offers and checkout, and the
// account page's plan and billing portal. Each relays what the API's /billing routes answer
// (api/src/billing/), as `{ data }` or `{ error }`.
//
// Checkout and the portal are Stripe's own pages: these return their address, and the page
// sends the browser there. Neither changes a plan: the API's webhook does, once Stripe says
// the subscription is paid for. Sandbox-only until ESA's authorisation (Linear ARC-2, ARC-5).
//
// The ones that change something are POSTs, which a cross-site page can't make with the
// visitor's cookies (they are SameSite=Lax).
import { createServerFn } from "@tanstack/react-start";
import type { BillingStatus, Interval, Offers, StripePage } from "api/rpc";
import { billingApi } from "./api";
import { sessionCookie } from "./session";

/** What a call came to: the data, or why not, as the API's own errors are shaped. */
export type BillingAnswer<T> =
  | { data: T; error?: undefined }
  | { error: { code: string; message: string }; data?: undefined };

const SIGNED_OUT = {
  error: { code: "sign_in_required", message: "Sign in to choose a plan." },
} as const;

/** An API answer's body, as it came. The API's error types aren't in its RPC types. */
async function relay<T>(request: Promise<{ json: () => Promise<unknown> }>): Promise<BillingAnswer<T>> {
  return (await (await request).json()) as BillingAnswer<T>;
}

/**
 * What can be bought, at Stripe's prices, for the pricing page. Null when the API couldn't
 * say, which the page shows as plans not yet on sale; a failure keeps the page out of the
 * page cache (apiFetch), so the next visitor asks again.
 */
export const getOffers = createServerFn({ method: "GET" }).handler(async (): Promise<Offers | null> => {
  try {
    const answer = await relay<Offers>(billingApi().offers.$get());
    return answer.data ?? null;
  } catch {
    return null;
  }
});

/** The signed-in visitor's plan and subscriptions, for the account page. */
export const getBilling = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingAnswer<BillingStatus>> => {
    const session = sessionCookie();
    if (!session) return SIGNED_OUT;
    try {
      return await relay<BillingStatus>(billingApi({ session }).$get());
    } catch {
      return { error: { code: "unavailable", message: "Billing couldn't be reached." } };
    }
  },
);

/** A Stripe Checkout for a plan, billed monthly or yearly. Its address, or why not. */
export const startCheckout = createServerFn({ method: "POST" })
  .validator((input: { plan: string; interval: Interval }) => ({
    plan: String(input.plan),
    interval: (input.interval === "year" ? "year" : "month") as Interval,
  }))
  .handler(async ({ data }): Promise<BillingAnswer<StripePage>> => {
    const session = sessionCookie();
    if (!session) return SIGNED_OUT;
    return relay<StripePage>(
      billingApi({ session }).checkout.$post({ json: { plan: data.plan, interval: data.interval } }),
    );
  });

/** A Stripe billing portal session: change plan, cancel, update a card, read invoices. */
export const openBillingPortal = createServerFn({ method: "POST" }).handler(
  async (): Promise<BillingAnswer<StripePage>> => {
    const session = sessionCookie();
    if (!session) return SIGNED_OUT;
    return relay<StripePage>(billingApi({ session }).portal.$post());
  },
);
