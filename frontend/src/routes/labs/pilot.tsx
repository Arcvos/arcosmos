import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { infoOf, sectionsOf } from "#/components/labs/engine";
import { LabsHeading, LabsPage, LabsSection, Point } from "#/components/labs/LabPages";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { Card, CardBody } from "#/components/ui/card";
import { LINK } from "#/components/ui/looks";
import { List } from "#/components/ui/prose";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { LABS, PILOT_VIDEO, activityOf, labPage, stepLink } from "#/lib/labs";
import { pageHead, siteUrl } from "#/lib/site";
import { LABS_CRUMB, breadcrumbs } from "#/lib/structured-data";

// Where an email to an instructor leads: the offer of a free semester, what it asks in
// return, and each lab with its chapters and length. The labs are read from the registry, so
// one that opens joins the table by itself. A draft doesn't, even in development.
export const Route = createFileRoute("/labs/pilot")({
  head: () =>
    pageHead({
      title: "Try the astronomy labs free for a semester | Arcosmos Labs",
      description:
        "Astronomy instructors: use labs on stars and exoplanets with your class, free for a semester in 2027, in return for feedback. They run in a browser, with no student accounts.",
      canonical: siteUrl("/labs/pilot"),
      structuredData: [breadcrumbs([LABS_CRUMB, { name: "Pilot", url: siteUrl("/labs/pilot") }])],
    }),
  component: PilotPage,
});

const OPEN = LABS.filter((lab) => !lab.draft);

function Reply({ variant }: { variant: "main" | "plain" }) {
  return (
    <Button asChild variant={variant} size="lg">
      <Link to="/contact" search={{ about: "pilot" }}>
        Ask to join
        <ArrowRightIcon />
      </Link>
    </Button>
  );
}

function PilotPage() {
  return (
    <LabsPage>
      <LabsHeading title="Use the labs free for a semester">
        <p>
          We're looking for a few introductory astronomy instructors to use these labs with their
          classes in spring or fall 2027. The semester is free. In return, we ask what worked and
          what didn't.
        </p>
        <div className="mt-1">
          <Reply variant="main" />
        </div>
      </LabsHeading>

      {PILOT_VIDEO && (
        <LabsSection id="video" title="See one in two minutes">
          <Card flush>
            {/* It has no sound: what it says is on the picture, and in full under it. */}
            <video
              controls
              playsInline
              preload="none"
              poster={PILOT_VIDEO.poster}
              src={PILOT_VIDEO.src}
              width={1280}
              height={720}
              aria-label="A student works through a lab, then the instructor sees the class's answers"
              className="aspect-video h-auto w-full bg-black"
            />
            <CardBody>
              <details>
                <summary className="cursor-pointer font-semibold">
                  What the video shows, in words
                </summary>
                <div className="mt-3 text-foreground/85">
                  <List ordered>
                    {PILOT_VIDEO.transcript.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </List>
                </div>
              </details>
            </CardBody>
          </Card>
        </LabsSection>
      )}

      <LabsSection id="labs" title="The labs">
        <p>
          The labs cover stars and exoplanets, not the Solar System, galaxies or cosmology. So they
          fit the stars half of a survey course, a “Stars and Galaxies” course up to the galaxies,
          or a course on exoplanets. Use as many or as few as you like: each activity stands on its
          own.
        </p>
        {OPEN.length > 0 && (
          <Card flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Activity</TableHead>
                  <TableHead>Lab</TableHead>
                  <TableHead>OpenStax Astronomy 2e</TableHead>
                  <TableHead numeric>Minutes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {OPEN.flatMap((lab) =>
                  lab.activities.map(infoOf).map((activity) => (
                    <TableRow key={`${lab.id}/${activity.id}`}>
                      <TableCell className="min-w-52 whitespace-normal">
                        <PageAnchor
                          link={stepLink(lab, activityOf(lab, activity.id)!, 0)}
                          className={LINK}
                        >
                          {activity.title}
                        </PageAnchor>
                      </TableCell>
                      <TableCell className="min-w-44 whitespace-normal">
                        <PageAnchor link={labPage(lab)} className={LINK}>
                          {lab.title}
                        </PageAnchor>
                      </TableCell>
                      <TableCell>{sectionsOf(activity)}</TableCell>
                      <TableCell numeric>{activity.minutes}</TableCell>
                    </TableRow>
                  )),
                )}
              </TableBody>
            </Table>
          </Card>
        )}
        <p>
          Follow any of them to do it as a student would. More labs are being built, and a pilot
          class can use each one as it opens.
        </p>
      </LabsSection>

      <LabsSection id="students" title="How a student uses one">
        <div className="grid gap-4 md:grid-cols-3">
          <Point title="They open your link">
            It works in the browser of a laptop or a phone. There's nothing to install and no
            account to make.
          </Point>
          <Point title="They answer from real data">
            Each step sets up a chart or a planetary system from published catalogs and asks one
            question. The page checks the answer and explains it.
          </Point>
          <Point title="They finish with a report">
            It lists every question and what they answered, to print or save as a PDF and hand in.
            If your class asks for names, you see who finished instead, and there's nothing to hand
            in.
          </Point>
        </div>
      </LabsSection>

      <LabsSection id="get" title="What you get">
        <List>
          <li>Every open lab, for all your sections, for the semester.</li>
          <li>
            A page for each class, showing how many students got each question right at first and
            the most common wrong answers.
          </li>
          <li>An answer key for every activity.</li>
          <li>
            A direct line to the person who builds the labs, for anything that breaks or doesn't
            suit your course.
          </li>
        </List>
      </LabsSection>

      <LabsSection id="ask" title="What we ask">
        <List>
          <li>A 20-minute call before you start, about your course and how you run labs.</li>
          <li>A 15-minute call, or an email, in the middle of the semester.</li>
          <li>A 30-minute call and a short survey at the end.</li>
          <li>Permission to quote you, only if you're happy to give it.</li>
        </List>
        <p>
          We plan to charge schools for the labs later, never students. A pilot doesn't turn into a
          bill: when the semester ends, you decide whether to go on.
        </p>
      </LabsSection>

      <LabsSection id="data" title="Student data and accessibility">
        <p>
          By default we store a class's answers without names. You can turn names on for a class,
          and we then delete them six months after each student starts. The{" "}
          <Link to="/privacy" className={LINK}>
            privacy policy
          </Link>{" "}
          says what we keep. Every step can be done with a keyboard alone, and the{" "}
          <Link to="/accessibility" className={LINK}>
            accessibility page
          </Link>{" "}
          lists what works and what doesn't yet.
        </p>
      </LabsSection>

      <LabsSection id="join" title="How to join">
        <p>
          Reply to our email, or write to us with your course, about how many students take it, and
          when you teach stars or exoplanets. We'll arrange the first call and set up your account.
        </p>
        <div>
          <Reply variant="plain" />
        </div>
      </LabsSection>
    </LabsPage>
  );
}
