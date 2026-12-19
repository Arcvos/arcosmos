import { Link, createFileRoute } from "@tanstack/react-router";
import { EyeIcon, KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { ClassroomHeading, ClassroomPage, useClasses } from "#/components/classroom/ClassroomPage";
import { classLine, count } from "#/components/classroom/format";
import { questionsOf } from "#/components/classroom/insight";
import { useKey } from "#/components/classroom/useKey";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { PANEL } from "#/components/ui/looks";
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
      <ClassroomHeading
        back={into && { to: "/classroom", label: "Classes" }}
        title={into ? "Choose an activity" : "Labs"}
        text={
          into
            ? `To assign to ${classLine(into)}. Each activity gets a link of its own.`
            : "Assign one activity at a time. Each gets a link of its own."
        }
      />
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
        <section className="flex flex-col gap-3.5 pt-5">
          <h2 className="text-md font-semibold">Coming soon</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {UPCOMING.map((lab) => (
              <li key={lab.id} className={cn(PANEL, "relative overflow-hidden")}>
                <img
                  src={lab.image.src}
                  alt=""
                  width={1200}
                  height={750}
                  loading="lazy"
                  className="aspect-2/1 w-full object-cover opacity-60"
                />
                <h3 className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-4.5 pt-8 pb-3.5 text-md font-semibold">
                  {lab.title}
                </h3>
              </li>
            ))}
          </ul>
        </section>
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
    <section
      id={lab.id}
      className={cn(
        PANEL,
        "grid scroll-mt-4 overflow-hidden lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]",
      )}
    >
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
      <div className="flex min-w-0 flex-col px-5 pt-5 pb-2 sm:px-7 sm:pt-6 sm:pb-3">
        <h2 className="heading text-xl">{lab.title}</h2>
        <p className="max-w-[72ch] pt-1.5 text-md text-foreground/85">{lab.summary}</p>
        <p className="pt-1 pb-4 text-sm text-muted-foreground">Goes with {lab.textbook}</p>
        <ul className="divide-y border-t">
          {activities.map((activity) => (
            <li
              key={activity.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 py-3.5"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <h3 className="text-md font-semibold">{activity.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {activity.minutes} minutes, {count(questionsOf(activity).length, "question")},
                  sections {activity.sections}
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
      </div>
    </section>
  );
}
