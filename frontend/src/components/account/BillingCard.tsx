// The account page's plan and billing: the plan the account is on, the subscription that
// pays for it, and the way to Stripe's billing portal to change plan, cancel or update a card.
//
// Back from a checkout (?billing=success), the plan may not have changed yet: the API's
// webhook changes it once Stripe says the subscription is paid for, usually within seconds.
// So the card asks again every two seconds, for up to a minute, until a subscription grants
// the plan, then reloads the page's figures.
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { BillingStatus, BillingSubscription } from "api/rpc";
import { formatDate } from "#/components/account/format";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import { LINK } from "#/components/ui/looks";
import { Message, Problem } from "#/components/ui/message";
import { getBilling, openBillingPortal, type BillingAnswer } from "#/server/billing";

/** How often, and how long, a page back from checkout asks whether the plan has changed. */
const POLL_MS = 2000;
const POLL_FOR_MS = 60_000;

/** The subscription that pays for the plan now, else the latest. */
const leading = (status: BillingStatus): BillingSubscription | undefined =>
  status.subscriptions.find((s) => s.grants && s.plan) ?? status.subscriptions[0];

function SubscriptionLine({ subscription }: { subscription: BillingSubscription }) {
  const { status, plan_name, current_period_end: renews, ends_at, cancel_at_period_end } = subscription;
  const plan = plan_name ?? "A plan";
  if (status === "past_due") {
    return (
      <p>
        {plan}: the last payment failed, and Stripe is trying again. Update your card in billing to
        keep the plan.
      </p>
    );
  }
  if (subscription.grants) {
    if (cancel_at_period_end || ends_at) {
      return <p>{plan} ends on {formatDate(ends_at ?? renews!)}, and the account moves to Free.</p>;
    }
    return renews ? <p>{plan} renews on {formatDate(renews)}.</p> : <p>{plan} is active.</p>;
  }
  if (status === "canceled") {
    return <p>{plan} ended{ends_at ? ` on ${formatDate(ends_at)}` : ""}.</p>;
  }
  return <p>{plan}: {status.replaceAll("_", " ")}.</p>;
}

export function BillingCard({
  initial,
  returning,
}: {
  initial: BillingAnswer<BillingStatus>;
  /** Back from Stripe's checkout. */
  returning: boolean;
}) {
  const router = useRouter();
  const [answer, setAnswer] = useState(initial);
  const [waiting, setWaiting] = useState(returning);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const status = answer.data;
  const paid = status?.subscriptions.some((s) => s.grants && s.plan) ?? false;

  useEffect(() => setAnswer(initial), [initial]);

  useEffect(() => {
    if (!waiting) return;
    if (paid) {
      setWaiting(false);
      // The plan, the quota and the key limit at the top of the page.
      void router.invalidate();
      return;
    }
    const started = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - started > POLL_FOR_MS) {
        setWaiting(false);
        return;
      }
      const next = await getBilling().catch(() => null);
      if (next?.data) setAnswer(next);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, paid, router]);

  if (!status) return null;
  // Nothing to say where plans aren't sold and none was ever bought, as in production until
  // billing opens.
  if (!status.available && status.subscriptions.length === 0) return null;

  async function portal() {
    setOpening(true);
    setProblem(null);
    try {
      const page = await openBillingPortal();
      if (page.data) {
        window.location.assign(page.data.url);
        return;
      }
      setProblem(page.error.message);
    } catch {
      setProblem("The billing portal couldn't be opened. Try again.");
    }
    setOpening(false);
  }

  const subscription = leading(status);

  return (
    <Card className="gap-4">
      <CardTitle
        text="Paid plans are billed monthly through Stripe. Changing or canceling a plan, cards and invoices are in billing."
      >
        Plan and billing
        {!status.livemode && <Badge variant="warn">Test mode</Badge>}
      </CardTitle>

      {waiting && (
        <Message title="Payment received" inset>
          <p>Your plan changes as soon as Stripe confirms the subscription, usually within seconds.</p>
        </Message>
      )}
      {returning && !waiting && !paid && (
        <Message title="Your plan hasn't changed yet" inset>
          <p>
            Stripe hasn't confirmed the subscription. Reload the page in a minute, or open billing to
            see where it stands.
          </p>
        </Message>
      )}

      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p>
          On the <span className="text-foreground">{status.plan.name}</span> plan.
        </p>
        {subscription && <SubscriptionLine subscription={subscription} />}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {status.customer && status.may_manage && status.available && (
          <Button onClick={portal} disabled={opening}>
            {opening ? "Opening billing…" : "Manage billing"}
            <ExternalLinkIcon />
          </Button>
        )}
        {!paid && status.available && (
          <Button asChild variant={status.customer ? "plain" : "main"}>
            <Link to="/pricing">
              See plans
              <ArrowRightIcon />
            </Link>
          </Button>
        )}
        {!status.may_manage && (
          <p className="text-sm text-muted-foreground">
            Only the account's owner can change its plan.{" "}
            <Link to="/pricing" className={LINK}>
              Plans
            </Link>
          </p>
        )}
      </div>
      {problem && <Problem>{problem}</Problem>}
    </Card>
  );
}
