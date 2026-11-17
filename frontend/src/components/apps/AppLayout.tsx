import { useRouter } from "@tanstack/react-router";
import { CircleAlertIcon, RotateCwIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Examples, SearchForm, type AppRoute, type Example } from "./SearchForm";

/**
 * A demo app's page: its title, its input, then its results. Until there are results, the
 * intro shows under the title; once there are, the header shrinks so the results come
 * first. While `pending`, the results dim until new ones arrive.
 */
export function AppShell({
  title,
  intro,
  compact,
  pending,
  input,
  children,
}: {
  title: string;
  intro: React.ReactNode;
  compact: boolean;
  pending: boolean;
  input: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <section
        className={cn(
          "gutter mx-auto flex max-w-4xl flex-col items-center gap-5 text-center",
          compact ? "pt-10 pb-10" : "pt-[clamp(3rem,10svh,6rem)] pb-12",
        )}
      >
        <h1
          className={cn(
            "font-display leading-[0.95] font-black text-balance font-stretch-125% uppercase",
            compact ? "text-[clamp(1.5rem,3vw,2.25rem)]" : "text-[clamp(2rem,5vw,3.75rem)]",
          )}
        >
          {title}
        </h1>
        {!compact && (
          <p className="max-w-[58ch] text-lg leading-relaxed text-foreground/85">{intro}</p>
        )}
        {input}
      </section>

      <section aria-live="polite" className="gutter mx-auto max-w-6xl">
        <div className={cn("transition-opacity", pending && "pointer-events-none opacity-50")}>
          {children}
        </div>
      </section>
    </main>
  );
}

/**
 * A demo app that takes one query: its title and search box, then its results. With no
 * query, the example queries show under the box.
 */
export function AppLayout({
  to,
  title,
  intro,
  query,
  pending,
  placeholder,
  submitLabel,
  examples,
  children,
}: {
  to: AppRoute;
  title: string;
  intro: React.ReactNode;
  query: string | undefined;
  pending: boolean;
  placeholder: string;
  submitLabel: string;
  examples: Example[];
  children: React.ReactNode;
}) {
  return (
    <AppShell
      title={title}
      intro={intro}
      compact={Boolean(query)}
      pending={pending}
      input={
        <>
          <SearchForm
            to={to}
            query={query}
            pending={pending}
            placeholder={placeholder}
            submitLabel={submitLabel}
          />
          {!query && <Examples to={to} examples={examples} />}
        </>
      }
    >
      {children}
    </AppShell>
  );
}

/** A feature an app demonstrates, for the cards it shows before a query. */
export interface Feature {
  icon: LucideIcon;
  title: string;
  text: string;
}

/** What an app shows before a query: the features it demonstrates. */
export function FeatureCards({ features }: { features: Feature[] }) {
  return (
    <ul className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
      {features.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex">
          <Card className="w-full gap-3 px-5 py-5">
            <span className="flex size-9 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
              <Icon className="size-4.5" />
            </span>
            <h2 className="text-base font-medium">{title}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** What an app shows when its server function couldn't reach the API at all. */
export function AppUnreachable({ app }: { app: string }) {
  const router = useRouter();
  return (
    <Alert variant="destructive" className="mx-auto max-w-3xl">
      <CircleAlertIcon />
      <AlertTitle>The {app} couldn't reach the Arcosmos API</AlertTitle>
      <AlertDescription>
        <p>It may be restarting. Try again in a moment.</p>
        <Button variant="outline" size="sm" onClick={() => router.invalidate()}>
          <RotateCwIcon data-icon="inline-start" />
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}
