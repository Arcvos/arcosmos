// The pages of the Classroom section (/labs): the frame they share, and the pieces a lab's
// own page is built from. A lab's page says what it teaches, lists its activities for a
// student to start, and hands a signed-in instructor each one's key.
import { ArrowRightIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import type { ActivityInfo } from "./engine";
import { PageAnchor, type PageLink } from "./LabStep";

/** A page of the section: under the fixed header, with the site's glow behind its heading. */
export function LabsPage({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex max-w-5xl flex-col gap-12 pt-[clamp(2.5rem,8svh,5rem)]">
        {children}
      </div>
    </main>
  );
}

/** A page's heading: what section it is in, its title, and a paragraph under it. */
export function LabsHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header className="flex max-w-3xl flex-col gap-4">
      <p className="text-xs font-medium tracking-[0.16em] text-nebula-soft uppercase">{eyebrow}</p>
      <h1 className="font-display text-[clamp(1.9rem,4.5vw,3.25rem)] leading-[0.98] font-black text-balance font-stretch-125% uppercase">
        {title}
      </h1>
      <div className="flex flex-col gap-3 text-base leading-relaxed text-muted-foreground">
        {children}
      </div>
    </header>
  );
}

export function LabsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A short point with a heading: how a lab works, what an instructor gets. */
export function Point({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="gap-2 px-5 py-5">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
    </Card>
  );
}

/**
 * A lab's activities: each with what a student finds out, where it starts, and its key for
 * an instructor. `onKey` opens a key; `keyBusy` names the activity whose key is loading.
 */
export function ActivityCards({
  activities,
  start,
  onKey,
  keyBusy,
  signedIn,
}: {
  activities: ActivityInfo[];
  /** The page an activity starts on. */
  start: (activity: string) => PageLink;
  onKey: (activity: string) => void;
  keyBusy: string | null;
  /** Whether someone is signed in; null while that isn't known yet. */
  signedIn: boolean | null;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {activities.map((activity) => (
        <Card key={activity.id} className="gap-3 px-5 py-5">
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-medium">{activity.title}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{activity.summary}</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Sections {activity.sections} · {activity.steps} steps · about {activity.minutes} minutes
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <PageAnchor link={start(activity.id)}>
                Start as a student
                <ArrowRightIcon data-icon="inline-end" />
              </PageAnchor>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={keyBusy !== null}
              title={
                signedIn === false
                  ? "Sign in to print every step's full answer, and how the page checks it"
                  : "Print every step's full answer, and how the page checks it"
              }
              onClick={() => onKey(activity.id)}
            >
              {keyBusy === activity.id ? (
                <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
              ) : (
                <KeyRoundIcon data-icon="inline-start" />
              )}
              {signedIn === false ? "Sign in for the key" : "Instructor's key"}
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
