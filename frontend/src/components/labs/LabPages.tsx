// The pages of the Classroom section (/labs): the frame they share, and the pieces a lab's
// own page is built from. A lab's page says what it teaches, lists its activities for a
// student to start, and hands a signed-in instructor each one's key.
import { ArrowRightIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import type { ActivityInfo } from "./engine";
import { PageAnchor, type PageLink } from "./LabStep";

// The section's pages are the site's ordinary content pages (components/layout/ContentPage).
/** A page of the section: under the fixed header, with the site's glow behind its heading. */
export const LabsPage = ContentPage;
/** A page's heading: what section it is in, its title, and a paragraph under it. */
export const LabsHeading = PageHeading;
export const LabsSection = PageSection;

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
