import { Link, createFileRoute, getRouteApi } from "@tanstack/react-router";
import { ClassCard, NewClass } from "#/components/classroom/ClassCard";
import { ClassroomPage, useClasses, useFreshResults } from "#/components/classroom/ClassroomPage";
import { classLine, count } from "#/components/classroom/format";
import { assignedActivity, worthGoingOver, type GoOver } from "#/components/classroom/insight";
import { PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card, CardBody } from "#/components/ui/card";
import { GroupLabel } from "#/components/ui/facts";
import { LINK_BUTTON } from "#/components/ui/looks";
import { pageHead } from "#/lib/site";

// The dashboard: a professor's classes, what each has been assigned and how it's going, led
// by the question most worth going over in class. Before there's a class, adding one comes first:
// a lab is assigned to one class at a time.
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

  const none = classes.length === 0;
  const goOver = worthGoingOver(classes, today);
  return (
    <ClassroomPage current="Classes" assign={!none}>
      {none ? (
        <PageHeading title="Add your classes">
          <p>
            Add each class you teach, one at a time, then choose labs for it. Every class gets its
            own student links, so its results stay apart.
          </p>
          <p>
            Want to see the labs first?{" "}
            <Link to="/classroom/labs" className={LINK_BUTTON}>
              Look through them
            </Link>
          </p>
        </PageHeading>
      ) : (
        <PageHeading title="Your classes" />
      )}
      {goOver && <WorthGoingOver {...goOver} />}
      {classes.map((of) => (
        <ClassCard key={of.id} of={of} />
      ))}
      <NewClass first={none} />
    </ClassroomPage>
  );
}

function WorthGoingOver({ class: of, assignment, missed }: GoOver) {
  const found = assignedActivity(assignment)!;
  const { marked, missed: commonest } = missed.summary;
  return (
    <Card asChild flush className="relative isolate">
      <section>
        {/* The lab's drawing, sinking into the card under the words. */}
        <img
          src={found.lab.image.src}
          alt=""
          width={1200}
          height={750}
          className="absolute inset-y-0 right-0 -z-10 hidden h-full w-[52%] mask-l-from-60% mask-l-to-100% object-cover lg:block"
        />
        <CardBody size="lg" className="max-w-xl items-start gap-3 lg:min-h-72 lg:justify-center">
          <GroupLabel>Worth going over in class</GroupLabel>
          <h2 className="heading text-3xl">
            {missed.wrong} of {marked} students missed “{missed.title}”
          </h2>
          {commonest && (
            <p className="text-md leading-relaxed text-foreground/85">
              The most common wrong answer at first, from {count(commonest.count, "student")}:{" "}
              <span className="font-semibold text-foreground">
                {commonest.group ?? commonest.answer}
              </span>
            </p>
          )}
          <p className="text-muted-foreground">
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
        </CardBody>
      </section>
    </Card>
  );
}
