import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { cn } from "cn";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#/components/ui/accordion";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { pageHead, siteUrl } from "#/lib/site";

export const Route = createFileRoute("/pricing")({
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
  name: string;
  blurb: string;
  /** A word before the price, such as "From", kept small so the price fits on one line. */
  pricePrefix?: string;
  price: string;
  period: string;
  /** The yearly option, or other terms shown under the price. */
  terms: string;
  requests: string;
  rate: string;
  features: { label: string; soon?: boolean }[];
  cta: string;
  /** Where the button leads. Without one, the plan can't be bought yet and its button is disabled. */
  href?: string;
  featured?: boolean;
};

// The numbers match the plans table (db/migrations/0013) and the rate tiers (RATE_TIERS in
// api/src/v1/rate-limit.ts); change them together. A Team plan exists there but isn't
// offered until accounts can have several members.
//
// Starter and Pro can't be bought until billing exists, which waits on ESA's authorisation for
// commercial use of Gaia data, so they have no href and their buttons are disabled. The
// Institution plan (from $5,000 a year, by contract) is left off until then too.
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
    name: "Starter",
    blurb: "For small apps and personal research pipelines.",
    price: "$19",
    period: "/ month",
    terms: "Or $190 a year, two months free.",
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
    name: "Pro",
    blurb: "For researchers running pipelines at scale.",
    price: "$49",
    period: "/ month",
    terms: "Or $490 a year, two months free.",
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
        <code className="font-mono text-[0.8rem] text-nebula-soft">POST /objects/resolve</code>, up
        to 100 identifiers
      </>
    ),
    counts: "1 request per 10 identifiers",
  },
  {
    what: (
      <>
        Background jobs: bulk queries, exports, cross-matches{" "}
        <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px] text-nebula-soft">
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
// bought and there is a way to contact us (see PLANS).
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
        Requests return 429 with the error code{" "}
        <code className="font-mono text-[0.8rem] text-nebula-soft">quota_exceeded</code> until the
        next month starts (UTC). We never bill overage automatically, so a quota is also a spending
        cap. Every response says how many requests you have left, and your account page shows where
        they went.
      </>
    ),
  },
  {
    question: "Can I use the free plan in production?",
    answer:
      "The free plan is a sandbox, for trying every endpoint, following tutorials, coursework and prototypes. Its 10,000 requests a month and one request a second suit a single person, not an app with users. Starter is built for small production apps and personal pipelines.",
  },
];

function Pricing() {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-144 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_28%,transparent),transparent_70%)]"
      />

      <section className="gutter mx-auto flex max-w-3xl flex-col items-center gap-5 pt-[clamp(3rem,10svh,6rem)] pb-14 text-center">
        <h1 className="font-display text-[clamp(2rem,5vw,3.75rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
          Pay for Scale, Not for Data
        </h1>
        <p className="max-w-[56ch] text-lg leading-relaxed text-foreground/85">
          Every plan gets every endpoint, every uncertainty and every citation. Plans differ only in
          how much you query, how fast, and the help you get.
        </p>
      </section>

      <section aria-label="Plans" className="gutter mx-auto max-w-6xl">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <li key={plan.name} className="flex">
              <PlanCard plan={plan} />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Prices in US dollars, before tax.
        </p>
      </section>

      <section aria-labelledby="counting" className="gutter mx-auto mt-24 max-w-4xl">
        <SectionHeading id="counting" title="What counts as a request">
          Every call has a capped cost: cones are at most 1° across, pages hold a fixed number of
          rows, and cursors fetch the rest. So one call is one request, with these exceptions.
        </SectionHeading>
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Request</TableHead>
                <TableHead className="px-4">Counts as</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {COUNTING.map((row, i) => (
                <TableRow key={i}>
                  <TableCell className="px-4 py-3 whitespace-normal">{row.what}</TableCell>
                  <TableCell className="px-4 py-3 whitespace-normal text-muted-foreground">
                    {row.counts}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      <section aria-labelledby="faq" className="gutter mx-auto mt-24 max-w-3xl">
        <SectionHeading id="faq" title="Questions" />
        <Accordion type="single" collapsible>
          {FAQ.map((item) => (
            <AccordionItem key={item.question} value={item.question} className="border-border/60">
              <AccordionTrigger className="py-4 text-base hover:no-underline">
                {item.question}
              </AccordionTrigger>
              <AccordionContent className="leading-relaxed text-muted-foreground">
                {item.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </main>
  );
}

function PlanCard({ plan }: { plan: Plan }) {
  return (
    <Card
      className={cn(
        "relative isolate w-full gap-6",
        plan.featured &&
          "ring-2 ring-nebula bg-[radial-gradient(90%_60%_at_100%_0%,color-mix(in_oklab,var(--color-nebula)_22%,transparent),transparent_70%)]",
      )}
    >
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          {plan.name}
          {plan.featured && (
            <Badge variant="secondary" className="text-nebula-soft">
              Best for research
            </Badge>
          )}
        </CardTitle>
        {/* Two lines tall on wide screens, so prices line up across the row of cards. */}
        <CardDescription className="lg:min-h-10">{plan.blurb}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-6">
        <div className="flex flex-col gap-1">
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            {plan.pricePrefix && <span className="text-muted-foreground">{plan.pricePrefix}</span>}
            <span className="font-display text-[2rem] leading-none font-black font-stretch-125%">
              {plan.price}
            </span>
            <span className="text-muted-foreground">{plan.period}</span>
          </p>
          <p className="text-xs text-muted-foreground">{plan.terms}</p>
        </div>

        <dl className="grid gap-2 rounded-lg border border-border bg-background/40 p-3 text-[13px]">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Requests</dt>
            <dd className="font-mono font-medium">{plan.requests}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Rate limit</dt>
            <dd className="font-mono font-medium">{plan.rate}</dd>
          </div>
        </dl>

        <ul className="flex flex-col gap-2.5">
          {plan.features.map((feature) => (
            <li key={feature.label} className="flex items-start gap-2">
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-nebula-soft" />
              <span>
                {feature.label}
                {feature.soon && (
                  <Badge
                    variant="secondary"
                    className="ml-1.5 h-4 px-1.5 align-middle text-[10px] text-nebula-soft"
                  >
                    Soon
                  </Badge>
                )}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>

      <CardFooter>
        {plan.href ? (
          <Button
            asChild
            size="lg"
            variant={plan.featured ? "default" : "outline"}
            className="w-full"
          >
            <a href={plan.href}>{plan.cta}</a>
          </Button>
        ) : (
          <Button size="lg" variant="outline" className="w-full" disabled>
            Coming soon
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

function SectionHeading({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-2">
      <h2
        id={id}
        className="font-display text-[clamp(1.5rem,3vw,2.25rem)] leading-none font-black font-stretch-125% uppercase"
      >
        {title}
      </h2>
      {children && <p className="leading-relaxed text-muted-foreground">{children}</p>}
    </div>
  );
}
