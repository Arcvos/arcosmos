import { Link, createFileRoute } from "@tanstack/react-router";
import { EyeIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { BackLink, ClassroomPage, useClasses } from "#/components/classroom/ClassroomPage";
import { classLine, count } from "#/components/classroom/format";
import { questionsOf } from "#/components/classroom/insight";
import { useKey } from "#/components/classroom/useKey";
import { sectionsOf } from "#/components/labs/engine";
import { LabCard } from "#/components/labs/LabCard";
import { PageAnchor } from "#/components/labs/LabStep";
import { PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card, CardBody, CardTitle } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { Message } from "#/components/ui/message";
import { LABS, UPCOMING, stepLink, type Lab, type LabActivity } from "#/lib/labs";
import { pageHead } from "#/lib/site";

// Every lab's activities, for a professor: try one, read its key, assign it. Opened from a
// class, it assigns to that class (`class`, its id).
export const Route = createFileRoute("/_classroom/classroom/labs")({
  validateSearch: (search: Record<string, unknown>): { class?: string } => ({
    class: typeof search.class === "string" ? search.class : undefined,
  }),
  head: () =>
    pageHead({
      title: "Labs to assign | Arcosmos",
      description: "The labs to assign to a class, with their answer keys.",
      noindex: true,
    }),
  component: LabLibrary,
});

function LabLibrary() {
  const { class: classId } = Route.useSearch();
  const into = useClasses().find((c) => c.id === classId);
  const key = useKey("/classroom/labs");
  return (
    <ClassroomPage current="Labs">
      <PageHeading
        eyebrow={into && <BackLink to="/classroom" label="Classes" />}
        title={into ? "Choose an activity" : "Labs"}
      >
        <p>
          {into
            ? `To assign to ${classLine(into)}. Each activity gets a link of its own.`
            : "An activity is assigned to one class at a time, and each class gets a link of its own."}
        </p>
      </PageHeading>
      {key.problem && (
        <Message tone="error" title="The key didn't open">
          <p>{key.problem.message}</p>
        </Message>
      )}
      {LABS.length === 0 && (
        <Message title="This copy of Arcosmos has no labs">
          <p>Their content isn't part of its open-source code.</p>
        </Message>
      )}
      {LABS.map((lab) => (
        <LabRows
          key={lab.id}
          lab={lab}
          classId={into?.id}
          keyBusy={key.busy}
          onKey={(id) => void key.open(lab, id)}
        />
      ))}
      {UPCOMING.length > 0 && (
        <PageSection title="Coming soon" className="pt-8">
          <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {UPCOMING.map((lab) => (
              <li key={lab.id}>
                <LabCard
                  title={lab.title}
                  image={lab.image}
                  summary={lab.summary}
                  badge="Coming soon"
                  facts={[lab.textbook]}
                />
              </li>
            ))}
          </ul>
        </PageSection>
      )}
    </ClassroomPage>
  );
}

function LabRows({
  lab,
  classId,
  keyBusy,
  onKey,
}: {
  lab: Lab;
  classId?: string;
  keyBusy: string | null;
  onKey: (activity: string) => void;
}) {
  const activities: LabActivity[] = lab.activities;
  return (
    <Card
      asChild
      flush
      className="scroll-mt-5 lg:grid lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]"
    >
      <section id={lab.id}>
        <div className="relative max-lg:aspect-21/9 max-lg:border-b">
          {/* It sinks into the card beside it on a wide screen. */}
          <img
            src={lab.image.src}
            alt={lab.image.alt}
            width={1200}
            height={750}
            className="absolute inset-0 size-full object-cover lg:mask-r-from-60% lg:mask-r-to-100%"
          />
        </div>
        <CardBody size="lg" className="pb-2 sm:pb-3">
          <div className="flex flex-col gap-2">
            <CardTitle size="lg" className="max-w-[72ch]" text={lab.summary}>
              {lab.title}
            </CardTitle>
            <p className="text-muted-foreground">Goes with {lab.textbook}</p>
          </div>
          <ul className="divide-y border-t">
            {activities.map((activity) => (
              <li
                key={activity.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 py-3.5"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="text-md font-semibold">{activity.title}</h3>
                  <p className={FINE_PRINT}>
                    {activity.minutes} minutes, {count(questionsOf(activity).length, "question")},
                    {sectionsOf(activity).toLowerCase()}
                  </p>
                </div>
                <div className="flex items-center gap-1 max-sm:-ml-3">
                  <Button asChild variant="quiet" size="sm">
                    <PageAnchor link={stepLink(lab, activity, 0)} target="_blank">
                      <EyeIcon />
                      Preview
                    </PageAnchor>
                  </Button>
                  <Button
                    variant="quiet"
                    size="sm"
                    disabled={keyBusy !== null}
                    title="Print every question's full answer, and how the page checks it"
                    onClick={() => onKey(activity.id)}
                  >
                    {keyBusy === activity.id ? (
                      <LoaderCircleIcon className="animate-spin" />
                    ) : (
                      <KeyRoundIcon />
                    )}
                    Key
                  </Button>
                  <Button asChild size="sm" className="ml-2">
                    <Link
                      to="/classroom/assign/$lab/$activity"
                      params={{ lab: lab.id, activity: activity.id }}
                      search={{ class: classId }}
                    >
                      Assign
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CardBody>
      </section>
    </Card>
  );
}
