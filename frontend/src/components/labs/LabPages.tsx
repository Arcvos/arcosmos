// The pages of the labs' home (/labs, on the labs' host: lib/hosts.ts): the frame they share, and the pieces a lab's
// own page is built from. A lab's page says what it teaches, lists its activities for a
// student to start, and hands a signed-in instructor each one's key.
import { ArrowRightIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { sectionsOf, type ActivityInfo } from "./engine";
import { PageAnchor, type PageLink } from "./LabStep";

// The section's pages are the site's ordinary content pages (components/layout/ContentPage).
export const LabsPage = ContentPage;
export const LabsHeading = PageHeading;
export const LabsSection = PageSection;

/** A short point with a heading: how a lab works, what an instructor gets. */
export function Point({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardTitle as="h3" text={children}>
        {title}
      </CardTitle>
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
        <Card key={activity.id}>
          <CardTitle as="h3" text={activity.summary}>
            {activity.title}
          </CardTitle>
          <p className={FINE_PRINT}>
            {sectionsOf(activity)} · {activity.steps} steps · about {activity.minutes} minutes
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-2">
            <Button variant="main" asChild size="sm">
              <PageAnchor link={start(activity.id)}>
                Start as a student
                <ArrowRightIcon />
              </PageAnchor>
            </Button>
            <Button
              variant="quiet"
              size="sm"
              disabled={keyBusy !== null}
              title={
                signedIn === false
                  ? "Sign in to print every step's full answer, and how the page checks it"
                  : "Print every step's full answer, and how the page checks it"
              }
              onClick={() => onKey(activity.id)}
            >
              {keyBusy === activity.id ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : (
                <KeyRoundIcon />
              )}
              {signedIn === false ? "Sign in for the key" : "Instructor's key"}
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
