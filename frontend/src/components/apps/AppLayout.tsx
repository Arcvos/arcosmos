import { useRouter } from "@tanstack/react-router";
import { RotateCwIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Card, CardTitle, IconTile } from "#/components/ui/card";

import { Message } from "#/components/ui/message";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";

/**
 * An app without a drawing (a list, a form): its title, its input, then its results. Until
 * there are results, the intro shows under the title; once there are, the title shrinks so
 * the results come first. While `pending`, the results dim until new ones arrive. An app that
 * draws something is a <Viewport> (viewport/) instead.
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
    <ContentPage>
      <div className="flex flex-col items-center gap-6">
        {compact ? (
          <h1 className="heading text-3xl">{title}</h1>
        ) : (
          <PageHeading title={title} align="center">
            <p>{intro}</p>
          </PageHeading>
        )}
        {input}
      </div>
      <section
        aria-live="polite"
        className={cn("transition-opacity", pending && "pointer-events-none opacity-50")}
      >
        {children}
      </section>
    </ContentPage>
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
    <ul className="grid gap-3 md:grid-cols-3">
      {features.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex">
          <Card className="w-full">
            <IconTile>
              <Icon />
            </IconTile>
            <CardTitle text={text}>{title}</CardTitle>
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
    <Message tone="error" title={`The ${app} couldn't reach the Arcosmos API`}>
      <p>It may be restarting. Try again in a moment.</p>
      <Button onClick={() => router.invalidate()}>
        <RotateCwIcon />
        Try again
      </Button>
    </Message>
  );
}
