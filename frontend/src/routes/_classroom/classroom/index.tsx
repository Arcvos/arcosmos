import { Link, createFileRoute, getRouteApi } from "@tanstack/react-router";
import { cn } from "cn";
import { ClassCard, NewClass } from "#/components/classroom/ClassCard";
import {
  ClassroomHeading,
  ClassroomPage,
  useClasses,
  useFreshResults,
} from "#/components/classroom/ClassroomPage";
import { classLine, count } from "#/components/classroom/format";
import { assignedActivity, worthGoingOver, type GoOver } from "#/components/classroom/insight";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { GroupLabel } from "#/components/ui/facts";
import { PANEL } from "#/components/ui/looks";
import { LABS, stepLink, type Lab } from "#/lib/labs";
import { pageHead } from "#/lib/site";

// The dashboard: a professor's classes, what each has been assigned and how it's going, led
// by the question most worth going over in class.
export const Route = createFileRoute("/_classroom/classroom/")({
  head: () =>
    pageHead({
      title: "Your classes | Arcosmos",
      description:
        "Assign Arcosmos's astronomy labs to your classes, and see what students answer.",
      noindex: true,
    }),
  component: ClassesPage,
});

function ClassesPage() {
  const classes = useClasses();
  const today = getRouteApi("/_classroom").useLoaderData({ select: (data) => data.today });
  useFreshResults();

  if (classes.length === 0) return <FirstLab />;
  const goOver = worthGoingOver(classes, today);
  return (
    <ClassroomPage current="Classes" assign>
      <ClassroomHeading title="Your classes" />
      {goOver && <WorthGoingOver {...goOver} />}
      {classes.map((of) => (
        <ClassCard key={of.id} of={of} />
      ))}
      <NewClass />
    </ClassroomPage>
  );
}

function WorthGoingOver({ class: of, assignment, missed }: GoOver) {
  const found = assignedActivity(assignment)!;
  const { marked, missed: commonest } = missed.summary;
  return (
    <section className={cn(PANEL, "relative isolate overflow-hidden")}>
      {/* The lab's drawing, sinking into the card under the words. */}
      <img
        src={found.lab.image.src}
        alt=""
        width={1200}
        height={750}
        className="absolute inset-y-0 right-0 -z-10 hidden h-full w-[52%] mask-l-from-60% mask-l-to-100% object-cover lg:block"
      />
      <div className="flex max-w-xl flex-col items-start gap-3 p-6 sm:p-7 lg:min-h-72 lg:justify-center">
        <GroupLabel>Worth going over in class</GroupLabel>
        <h2 className="heading text-3xl">
          {missed.wrong} of {marked} students missed “{missed.title}”
        </h2>
        {commonest && (
          <p className="text-md text-foreground/85">
            The most common wrong answer at first, from {count(commonest.count, "student")}:{" "}
            <span className="font-semibold text-foreground">
              {commonest.group ?? commonest.answer}
            </span>
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {found.activity.title}, for {classLine(of)}
        </p>
        <Button asChild variant="main" size="lg" className="mt-1">
          <Link
            to="/classroom/assignments/$id"
            params={{ id: assignment.id }}
            search={{ q: missed.number }}
          >
            See their answers
          </Link>
        </Button>
      </div>
    </section>
  );
}

/** Before there's a class: the labs, each a way in. */
function FirstLab() {
  return (
    <ClassroomPage current="Classes">
      <ClassroomHeading
        title="Assign your first lab"
        text="Choose an activity and send your class its link. What they answer shows up here, question by question."
      />
      <div className="grid gap-5 md:grid-cols-2">
        {LABS.map((lab) => (
          <LabOffer key={lab.id} lab={lab} />
        ))}
      </div>
    </ClassroomPage>
  );
}

function LabOffer({ lab }: { lab: Lab }) {
  return (
    <section className={cn(PANEL, "flex flex-col overflow-hidden")}>
      <img
        src={lab.image.src}
        alt={lab.image.alt}
        width={1200}
        height={750}
        className="aspect-[19/10] w-full object-cover"
      />
      <div className="flex flex-1 flex-col gap-2 p-6">
        <h2 className="heading text-xl">{lab.title}</h2>
        <p className="text-md text-foreground/85">{lab.summary}</p>
        <p className="text-sm text-muted-foreground">
          {count(lab.activities.length, "activity", "activities")}, {lab.textbook}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          <Button asChild variant="main" size="lg">
            <Link to="/classroom/labs" hash={lab.id}>
              Choose an activity
            </Link>
          </Button>
          <Button asChild size="lg">
            <PageAnchor link={stepLink(lab, lab.activities[0], 0)} target="_blank">
              Try it yourself
            </PageAnchor>
          </Button>
        </div>
      </div>
    </section>
  );
}
