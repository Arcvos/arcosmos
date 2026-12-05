import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { LabsHeading, LabsPage, LabsSection, Point } from "#/components/labs/LabPages";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { LABS } from "#/lib/labs";
import { pageHead, siteUrl } from "#/lib/site";
import { CLASSROOM_CRUMB, breadcrumbs } from "#/lib/structured-data";

export const Route = createFileRoute("/labs/")({
  head: () =>
    pageHead({
      title: "Classroom: astronomy labs on real data | Arcosmos",
      description:
        "Labs for introductory astronomy, built on Arcosmos's instruments: students work on real catalog data, a step at a time, with checked answers, a report to hand in and an instructor's key.",
      canonical: siteUrl("/labs"),
      structuredData: [breadcrumbs([CLASSROOM_CRUMB])],
    }),
  component: Classroom,
});

function Classroom() {
  return (
    <LabsPage>
      <LabsHeading eyebrow="Classroom" title="Labs on Real Data">
        <p>
          Labs for introductory astronomy, built on the same instruments as the apps on this site.
          Students work on real catalog data, a step at a time, and every answer is checked against
          that data.
        </p>
      </LabsHeading>

      <LabsSection title="Labs">
        {/* A clone of the public repo has no labs: their content is in a private repo. */}
        {LABS.length === 0 && (
          <p className="text-sm text-muted-foreground">
            This copy of Arcosmos has no labs. Their content isn't part of its open-source code.
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {LABS.map((lab) => (
            <Card key={lab.id} className="gap-3 px-5 py-5">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-base font-medium">{lab.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{lab.summary}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                {lab.textbook} · {lab.activities.length} activities
              </p>
              <ul className="flex flex-col gap-1 text-sm text-foreground/85">
                {lab.activities.map((activity) => (
                  <li key={activity.id}>
                    {activity.title}
                    <span className="text-muted-foreground"> · {activity.minutes} min</span>
                  </li>
                ))}
              </ul>
              <Button asChild size="sm" className="mt-auto self-start">
                <Link to="/labs/$lab" params={{ lab: lab.id }}>
                  Open the lab
                  <ArrowRightIcon data-icon="inline-end" />
                </Link>
              </Button>
            </Card>
          ))}
        </div>
      </LabsSection>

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
            A lab opens from a link, and any step can be linked from a syllabus. Answers stay in the
            student's browser tab, and leave it as a report they print or save as a PDF.
          </Point>
        </div>
      </LabsSection>

      <LabsSection title="For instructors">
        <div className="grid gap-4 md:grid-cols-2">
          <Point title="A key for every activity">
            Each activity has an instructor's key: every step's full answer, and how the page checks
            it. Sign in to open one.
          </Point>
          <Point title="Built on free instruments">
            The instruments themselves stay free for anyone, under{" "}
            <Link to="/apps/hr" className="text-nebula-soft underline-offset-3 hover:underline">
              Apps
            </Link>
            . A lab adds the activities, the checking and the report.
          </Point>
        </div>
      </LabsSection>
    </LabsPage>
  );
}
