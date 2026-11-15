import { createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, CheckIcon, GraduationCapIcon } from "lucide-react";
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

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing | Arcosmos" },
      {
        name: "description",
        content:
          "Arcosmos API pricing. A free plan of 100,000 requests a month, with every endpoint, uncertainty and citation on every plan. Paid plans add volume, speed and support.",
      },
    ],
  }),
  component: Pricing,
});

// The href values are placeholders until sign-up, billing and contact pages exist.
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
  href: string;
  featured?: boolean;
};

const PLANS: Plan[] = [
  {
    name: "Free",
    blurb: "For exploring the API, coursework and side projects.",
    price: "$0",
    period: "/ month",
    terms: "No card needed. Never billed.",
    requests: "100,000 / month",
    rate: "10 / second",
    features: [
      { label: "Every endpoint and catalog" },
      { label: "Uncertainties, provenance and citations" },
      { label: "One API key" },
      { label: "Community support" },
    ],
    cta: "Get a free key",
    href: "#",
  },
  {
    name: "Pro",
    blurb: "For researchers running their own pipelines.",
    price: "$49",
    period: "/ month",
    terms: "Or $490 a year, two months free.",
    requests: "2,000,000 / month",
    rate: "50 / second",
    features: [
      { label: "Everything in Free" },
      { label: "Extra requests: 1M for $20, bought ahead" },
      { label: "Background jobs for bulk queries and exports", soon: true },
      { label: "Email support" },
    ],
    cta: "Start with Pro",
    href: "#",
    featured: true,
  },
  {
    name: "Team",
    blurb: "For research groups sharing one quota.",
    price: "$299",
    period: "/ month",
    terms: "Or $2,990 a year, two months free.",
    requests: "20,000,000 / month",
    rate: "200 / second",
    features: [
      { label: "Everything in Pro" },
      { label: "Up to 10 API keys on one quota" },
      { label: "Usage broken down by key" },
      { label: "Priority support" },
    ],
    cta: "Start with Team",
    href: "#",
  },
  {
    name: "Institution",
    blurb: "For departments, observatories and agencies.",
    pricePrefix: "From",
    price: "$5,000",
    period: "/ year",
    terms: "Invoiced. Purchase orders accepted.",
    requests: "Set by contract",
    rate: "Set by contract",
    features: [
      { label: "Everything in Team" },
      { label: "Campus-wide access" },
      { label: "Uptime SLA" },
      { label: "A named contact" },
    ],
    cta: "Contact us",
    href: "#",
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
    what: "Data fetched live from SIMBAD, Gaia or VizieR",
    counts: "Its own daily allowance: 100 on Free, 5,000 on Pro, 25,000 on Team",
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
];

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
        <code className="font-mono text-[0.8rem] text-nebula-soft">quota_exceeded</code> until your
        next billing month starts. We never bill overage automatically. On Pro and Team you can buy
        extra requests ahead of time, 1 million for $20, or upgrade at any point.
      </>
    ),
  },
  {
    question: "Can my university pay by invoice?",
    answer:
      "Yes. Pro and Team can be paid yearly, and Institution contracts are invoiced and accept purchase orders. Contact us for a quote your grants office can use.",
  },
  {
    question: "Can I change or cancel my plan?",
    answer:
      "At any time. Upgrades apply immediately. Downgrades and cancellations take effect at the end of the billing period.",
  },
  {
    question: "Can my research group join the pilot?",
    answer:
      "We're giving selected research groups free access while the API grows, in exchange for feedback on real workflows. Tell us what you're working on.",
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
        <Badge variant="outline" className="border-nebula/50 bg-background/40">
          Pricing
        </Badge>
        <h1 className="font-display text-[clamp(2rem,5vw,3.75rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
          Pay for Scale, Not for Data
        </h1>
        <p className="max-w-[56ch] text-lg leading-relaxed text-foreground/85">
          Every plan gets every endpoint, every uncertainty and every citation. Plans differ only in
          how much you query, how fast, and the help you get.
        </p>
      </section>

      <section aria-label="Plans" className="gutter mx-auto max-w-7xl">
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

      <section aria-label="Academic access" className="gutter mx-auto mt-12 max-w-7xl">
        <Card className="flex-col gap-4 px-6 py-6 md:flex-row md:items-center">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
            <GraduationCapIcon className="size-5" />
          </span>
          <div className="flex flex-1 flex-col gap-1">
            <h2 className="text-base font-medium">Researchers get five times more for free</h2>
            <p className="text-sm text-muted-foreground">
              Sign in with your ORCID iD and your free plan rises to 500,000 requests a month.
            </p>
          </div>
          <Button asChild variant="outline" size="lg" className="self-start md:self-auto">
            <a href="#">
              Verify with ORCID
              <ArrowRightIcon data-icon="inline-end" />
            </a>
          </Button>
        </Card>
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
        <CardDescription className="xl:min-h-10">{plan.blurb}</CardDescription>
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
        <Button
          asChild
          size="lg"
          variant={plan.featured ? "default" : "outline"}
          className="w-full"
        >
          <a href={plan.href}>{plan.cta}</a>
        </Button>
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
