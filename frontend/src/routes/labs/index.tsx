import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { LabCard } from "#/components/labs/LabCard";
import { LabsHeading, LabsPage, LabsSection, Point } from "#/components/labs/LabPages";
import { LABS, UPCOMING, labPage } from "#/lib/labs";
import { pageHead, siteUrl } from "#/lib/site";
import { LABS_CRUMB, breadcrumbs } from "#/lib/structured-data";
import { Button } from "#/components/ui/button";
import { LINK } from "#/components/ui/looks";

export const Route = createFileRoute("/labs/")({
  head: () =>
    pageHead({
      title: "Astronomy labs on real data | Arcosmos Labs",
      description:
        "Labs for introductory astronomy, built on Arcosmos's instruments: students work on real catalog data, a step at a time, with checked answers, a report to hand in and an instructor's key.",
      canonical: siteUrl("/labs"),
      structuredData: [breadcrumbs([LABS_CRUMB])],
    }),
  component: Classroom,
});

function Classroom() {
  return (
    <LabsPage>
      <LabsHeading title="Labs on real data">
        <p>
          Labs for introductory astronomy, built on the same instruments as{" "}
          <Link to="/apps" className={LINK}>
            Arcosmos's apps
          </Link>
          . Students work on real catalog data, a step at a time, and every answer is checked
          against that data.
        </p>
        <p>
          Do you teach astronomy?{" "}
          <Link to="/labs/pilot" className={LINK}>
            Use the labs with your class, free for a semester
          </Link>
          .
        </p>
      </LabsHeading>

      <LabsSection title="Labs">
        {/* A clone of the public repo has no labs: their content is in a private repo. */}
        {LABS.length === 0 && (
          <p className="text-sm text-muted-foreground">
            This copy of Arcosmos has no labs. Their content isn't part of its open-source code.
          </p>
        )}
        <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2">
          {LABS.map((lab) => (
            <li key={lab.id}>
              <LabCard
                title={lab.title}
                image={lab.image}
                summary={lab.summary}
                badge={count(lab.activities.length, "activity", "activities")}
                facts={[minutesOf(lab.activities.map((a) => a.minutes)), lab.textbook]}
                link={labPage(lab)}
              />
            </li>
          ))}
        </ul>
      </LabsSection>

      {UPCOMING.length > 0 && (
        <LabsSection title="Coming soon">
          <ul className="grid gap-x-6 gap-y-10 md:grid-cols-2">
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
        </LabsSection>
      )}

      <LabsSection title="How a lab works">
        <div className="grid gap-4 md:grid-cols-3">
          <Point title="One step, one question">
            Each step sets the instrument, says what to look at, and asks one thing: a prediction, a
            choice, a number to work out, a group of stars to find, or a few sentences to write.
          </Point>
          <Point title="Checked against the data">
            Answers are checked against the catalogs on the page, not against a number someone typed
            in, and each explanation gives the figures from the student's own page.
          </Point>
          <Point title="Nothing to install, no student accounts">
            A lab opens from a link, and ends in a report the student prints or saves as a PDF.
            Answers stay in their browser tab. From a link made for a class, they join its results
            too, without a name.
          </Point>
        </div>
      </LabsSection>

      <LabsSection title="For instructors">
        <div className="grid gap-4 md:grid-cols-3">
          <Point title="Your classes in one place">
            Assign an activity to a class and send its students the link. You see what they answered
            as they work: how many got each question right, and which wrong answers came up most.
          </Point>
          <Point title="A key for every activity">
            Each activity has an instructor's key: every step's full answer, and how the page checks
            it.
          </Point>
          <Point title="Built on free instruments">
            The instruments themselves stay free for anyone, under{" "}
            <Link to="/apps" className={LINK}>
              Apps
            </Link>
            . A lab adds the activities, the checking and the report.
          </Point>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="main">
            <Link to="/labs/pilot">
              Use them free for a semester
              <ArrowRightIcon />
            </Link>
          </Button>
          <Button asChild>
            <Link to="/classroom">Open your classes</Link>
          </Button>
        </div>
      </LabsSection>
    </LabsPage>
  );
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** How long an activity takes: "15–20 min each", or "20 min" for one. */
function minutesOf(minutes: number[]) {
  const least = Math.min(...minutes);
  const most = Math.max(...minutes);
  const span = least === most ? `${least} min` : `${least}–${most} min`;
  return minutes.length > 1 ? `${span} each` : span;
}
