import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import type { Interval, Offer, Offers } from "api/rpc";
import { cn } from "cn";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { pageHead, siteUrl } from "#/lib/site";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { SEGMENTS, segment } from "#/components/ui/controls";
import { LINK, WELL } from "#/components/ui/looks";
import { Message, Problem } from "#/components/ui/message";
import { Code } from "#/components/ui/prose";
import { getOffers, startCheckout } from "#/server/billing";

interface PricingSearch {
  /** Back from Stripe's checkout without paying (api/src/billing/, cancel_url). */
  billing?: "canceled";
}

export const Route = createFileRoute("/pricing")({
  validateSearch: (search: Record<string, unknown>): PricingSearch => ({
    billing: search.billing === "canceled" ? "canceled" : undefined,
  }),
  // What Stripe sells, and at what price. Nothing about the visitor, so the page stays in the
  // page cache; checkout asks for their session only when a button is pressed.
  loader: () => getOffers(),
  head: () =>
    pageHead({
      title: "Pricing | Arcosmos",
      description:
        "Arcosmos API pricing. A free sandbox of 10,000 requests a month, and paid plans from $19 for production apps and research pipelines. Every endpoint, uncertainty and citation on every plan.",
      canonical: siteUrl("/pricing"),
    }),
  component: Pricing,
});

type Plan = {
  /** The plan's id in the plans table, for one that can be bought through Stripe. */
  id?: string;
  name: string;
  blurb: string;
  /** A word before the price, such as "From", kept small so the price fits on one line. */
  pricePrefix?: string;
  price: string;
  period: string;
  /** The yearly option, or other terms shown under the price. */
  terms: string;
  /** The plan billed yearly, shown while the page shows yearly prices. */
  yearly?: { price: string; terms: string };
  requests: string;
  rate: string;
  features: { label: string; soon?: boolean }[];
  cta: string;
  /**
   * Where the button leads. Without one, the plan is bought through Stripe where the API offers
   * it (GET /billing/offers), and otherwise can't be bought yet: its button is disabled.
   */
  href?: string;
  featured?: boolean;
};

// The numbers match the plans table (db/migrations/0013) and the rate tiers (RATE_TIERS in
// api/src/v1/rate-limit.ts); change them together. A Team plan exists there but isn't
// offered until accounts can have several members.
//
// Starter and Pro are bought through Stripe (api/src/billing/), where the API offers them. Until
// ESA authorises commercial use of Gaia data (Linear ARC-2), billing runs only in Stripe's
// sandbox: production offers nothing and the buttons stay disabled, and a site with a sandbox
// key says it is test mode. Each is sold monthly or yearly, as the page's switch shows them. The
// Institution plan (from $5,000 a year, by contract) isn't in Stripe yet.
const PLANS: Plan[] = [
  {
    name: "Free",
    blurb: "For trying the API: tutorials, coursework and prototypes.",
    price: "$0",
    period: "/ month",
    terms: "No card needed. Never billed.",
    requests: "10,000 / month",
    rate: "1 / second",
    features: [
      { label: "Every endpoint and catalog" },
      { label: "Uncertainties, provenance and citations" },
      { label: "Two API keys" },
      { label: "Community support" },
    ],
    cta: "Get a free key",
    href: "/api-keys",
  },
  {
    id: "starter",
    name: "Starter",
    blurb: "For small apps and personal research pipelines.",
    price: "$19",
    period: "/ month",
    terms: "Or $190 a year, two months free.",
    yearly: { price: "$190", terms: "Two months free. Or $19 a month." },
    requests: "250,000 / month",
    rate: "5 / second",
    features: [
      { label: "Everything in Free" },
      { label: "Five API keys" },
      { label: "Usage by day, route and key" },
      { label: "Email support" },
    ],
    cta: "Start with Starter",
  },
  {
    id: "pro",
    name: "Pro",
    blurb: "For researchers running pipelines at scale.",
    price: "$49",
    period: "/ month",
    terms: "Or $490 a year, two months free.",
    yearly: { price: "$490", terms: "Two months free. Or $49 a month." },
    requests: "2,000,000 / month",
    rate: "20 / second",
    features: [
      { label: "Everything in Starter" },
      { label: "Ten API keys" },
      { label: "Background jobs for bulk queries and exports", soon: true },
      { label: "Priority email support" },
    ],
    cta: "Start with Pro",
    featured: true,
  },
];

const COUNTING: { what: React.ReactNode; counts: React.ReactNode }[] = [
  { what: "Any API call, including cached responses", counts: "1 request" },
  { what: "A large result, read with cursors", counts: "1 request per page" },
  {
    what: (
      <>
        <Code>POST /objects/resolve</Code>, up to 100 identifiers
      </>
    ),
    counts: "1 request per 10 identifiers",
  },
  {
    what: (
      <>
        Background jobs: bulk queries, exports, cross-matches{" "}
        <Badge variant="main" className="ml-1">
          Soon
        </Badge>
      </>
    ),
    counts: "A separate meter, priced when jobs launch",
  },
  { what: "Server errors (5xx) and rate-limit replies (429)", counts: "Not counted" },
  { what: "Checking your account and keys (/account, /api-keys)", counts: "Not counted" },
];

// Questions about paying, invoices, changing plans and the pilot are left out until plans can be
// bought (see PLANS).
const FAQ: { question: string; answer: React.ReactNode }[] = [
  {
    question: "Is the data itself free?",
    answer:
      "Yes. Arcosmos serves public data from Gaia, SIMBAD, VizieR and the NASA Exoplanet Archive, and no plan limits which of it you can see. Every response carries its uncertainties, catalog releases, licenses and citations. You pay for volume, speed, background compute and support.",
  },
  {
    question: "What happens when I reach my quota?",
    answer: (
      <>
        Requests return 429 with the error code <Code>quota_exceeded</Code> until the next month
        starts (UTC). We never bill overage automatically, so a quota is also a spending cap. Every
        response says how many requests you have left, and your account page shows where they went.
      </>
    ),
  },
  {
    question: "Can I use the free plan in production?",
    answer:
      "The free plan is a sandbox, for trying every endpoint, following tutorials, coursework and prototypes. Its 10,000 requests a month and one request a second suit a single person, not an app with users. Starter is built for small production apps and personal pipelines.",
  },
];

/** A price as Stripe gives it, in its smallest unit: `$19`, or `$19.50`. */
function priceOf(offer: Offer): string {
  const amount = offer.unit_amount / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: offer.currency.toUpperCase(),
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

function Pricing() {
  const offers = Route.useLoaderData();
  const { billing } = Route.useSearch();
  const [interval, chooseInterval] = useState<Interval>("month");
  const offerOf = (plan: Plan) =>
    plan.id ? offers?.offers.find((o) => o.plan === plan.id && o.interval === interval) : undefined;

  return (
    <ContentPage>
      <PageHeading title="Pay for scale, not for data" align="center">
        <p>
          Every plan gets every endpoint, every uncertainty and every citation. Plans differ only in
          how much you query, how fast, and the help you get.
        </p>
      </PageHeading>

      {billing === "canceled" && (
        <Message title="Checkout was canceled" className="mx-auto">
          <p>Nothing was charged, and your plan is as it was.</p>
        </Message>
      )}
      {offers?.available && !offers.livemode && <TestMode />}

      <section aria-label="Plans" className="flex flex-col gap-4">
        <div role="group" aria-label="Billed" className={cn(SEGMENTS, "mx-auto w-full max-w-sm")}>
          {(["month", "year"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={interval === choice}
              onClick={() => chooseInterval(choice)}
              className={segment(interval === choice)}
            >
              {choice === "month" ? "Monthly" : "Yearly, two months free"}
            </button>
          ))}
        </div>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <li key={plan.name} className="flex">
              <PlanCard plan={plan} interval={interval} offer={offerOf(plan)} offers={offers} />
            </li>
          ))}
        </ul>
        <p className="text-center text-sm text-muted-foreground">
          Prices in US dollars, before tax.
        </p>
      </section>

      <PageSection id="counting" title="What counts as a request">
        <p>
          Every call has a capped cost: cones are at most 1° across, pages hold a fixed number of
          rows, and cursors fetch the rest. So one call is one request, with these exceptions.
        </p>
        <Card flush>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Request</TableHead>
                <TableHead>Counts as</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {COUNTING.map((row, i) => (
                <TableRow key={i}>
                  <TableCell className="whitespace-normal">{row.what}</TableCell>
                  <TableCell className="whitespace-normal text-muted-foreground">
                    {row.counts}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </PageSection>

      <PageSection id="faq" title="Questions">
        <Accordion type="single" collapsible>
          {FAQ.map((item) => (
            <AccordionItem key={item.question} value={item.question}>
              <AccordionTrigger>{item.question}</AccordionTrigger>
              <AccordionContent>{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </PageSection>
    </ContentPage>
  );
}

/** Said wherever plans are sold from Stripe's sandbox: nothing is really charged. */
function TestMode() {
  return (
    <Message title="Test mode" className="mx-auto">
      <p>
        Plans are sold from Stripe's sandbox here, so no real payment is taken. Pay with Stripe's
        test card, <Code>4242 4242 4242 4242</Code>, any future date and any three digits.
      </p>
    </Message>
  );
}

function PlanCard({
  plan,
  interval,
  offer,
  offers,
}: {
  plan: Plan;
  interval: Interval;
  offer?: Offer;
  offers: Offers | null;
}) {
  const yearly = interval === "year" ? plan.yearly : undefined;
  return (
    <Card className={cn("w-full gap-6", plan.featured && "border-nebula ring-1 ring-nebula")}>
      {/* Two lines tall on wide screens, so prices line up across the row of cards. */}
      <CardTitle text={plan.blurb} className="lg:min-h-19">
        {plan.name}
        {plan.featured && <Badge variant="main">Best for research</Badge>}
      </CardTitle>

      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-1.5">
          {plan.pricePrefix && <span className="text-muted-foreground">{plan.pricePrefix}</span>}
          <span className="heading text-3xl">
            {offer ? priceOf(offer) : (yearly?.price ?? plan.price)}
          </span>
          <span className="text-muted-foreground">{yearly ? "/ year" : plan.period}</span>
        </p>
        <p className="text-xs text-muted-foreground">{yearly?.terms ?? plan.terms}</p>
      </div>

      <dl className={cn(WELL, "grid gap-2 px-4 py-3")}>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Requests</dt>
          <dd className="font-semibold tabular-nums">{plan.requests}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Rate limit</dt>
          <dd className="font-semibold tabular-nums">{plan.rate}</dd>
        </div>
      </dl>

      <ul className="flex flex-1 flex-col gap-2.5">
        {plan.features.map((feature) => (
          <li key={feature.label} className="flex items-start gap-2">
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-nebula-soft" />
            <span>
              {feature.label}
              {feature.soon && (
                <Badge variant="main" className="ml-1.5 align-middle">
                  Soon
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>

      {plan.href ? (
        <Button asChild size="lg" variant={plan.featured ? "main" : "plain"} className="w-full">
          <a href={plan.href}>{plan.cta}</a>
        </Button>
      ) : offer ? (
        <CheckoutButton plan={plan} interval={interval} testMode={offers?.livemode === false} />
      ) : (
        <Button size="lg" variant="plain" className="w-full" disabled>
          Coming soon
        </Button>
      )}
    </Card>
  );
}

/**
 * Opens Stripe's checkout for a plan. Someone signed out signs in first and comes back here;
 * someone who already has a plan is sent to their account, where the billing portal changes it.
 */
function CheckoutButton({
  plan,
  interval,
  testMode,
}: {
  plan: Plan;
  interval: Interval;
  testMode: boolean;
}) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);

  async function buy() {
    setPending(true);
    setProblem(null);
    try {
      const answer = await startCheckout({ data: { plan: plan.id!, interval } });
      if (answer.data) {
        window.location.assign(answer.data.url);
        return;
      }
      if (answer.error.code === "sign_in_required") {
        await navigate({ to: "/sign-in", search: { redirect: "/pricing" } });
        return;
      }
      setProblem(answer.error);
    } catch {
      setProblem({ code: "unavailable", message: "Checkout couldn't be opened. Try again." });
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        size="lg"
        variant={plan.featured ? "main" : "plain"}
        className="w-full"
        onClick={buy}
        disabled={pending}
      >
        {pending ? "Opening checkout…" : plan.cta}
        {testMode && !pending && <Badge variant="warn">Test</Badge>}
      </Button>
      {problem && (
        <Problem>
          {problem.code === "already_subscribed" ? (
            <>
              You already have a plan.{" "}
              <Link to="/account" className={LINK}>
                Change it from your account
              </Link>
              .
            </>
          ) : (
            problem.message
          )}
        </Problem>
      )}
    </div>
  );
}
