import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useKey } from "#/components/classroom/useKey";
import { infoOf } from "#/components/labs/engine";
import {
  ActivityCards,
  LabsHeading,
  LabsPage,
  LabsSection,
  Point,
} from "#/components/labs/LabPages";
import { PageAnchor } from "#/components/labs/LabStep";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { activityOf, labOf, stepLink, type Lab } from "#/lib/labs";
import { appImage } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { CLASSROOM_CRUMB, breadcrumbs } from "#/lib/structured-data";
import { LINK } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";

// A lab's own page: what it is, its activities, each to start as a student or to open the
// key to, and what its lab.ts says of it (lib/labs.ts). An unknown lab goes to /labs.
export const Route = createFileRoute("/labs/$lab/")({
  beforeLoad: ({ params }) => {
    if (!labOf(params.lab)) throw redirect({ to: "/labs" });
  },
  head: ({ params }) => {
    const lab = labOf(params.lab);
    return lab
      ? pageHead({
          title: `${lab.short} | Classroom | Arcosmos`,
          description: lab.description,
          canonical: siteUrl(`/labs/${lab.id}`),
          image: appImage(`/apps/${lab.instrument}`),
          structuredData: [
            breadcrumbs([CLASSROOM_CRUMB, { name: lab.title, url: siteUrl(`/labs/${lab.id}`) }]),
          ],
        })
      : {};
  },
  component: LabRoute,
});

function LabRoute() {
  const lab = labOf(Route.useParams().lab);
  return lab ? <LabPage lab={lab} /> : null;
}

function LabPage({ lab }: { lab: Lab }) {
  const { data: session, isPending } = authClient.useSession();
  const key = useKey(`/labs/${lab.id}`);

  const last = lab.sections.length - 1;
  return (
    <LabsPage>
      <LabsHeading title={lab.title}>
        <p>{lab.summary}</p>
        <p className="text-sm">
          Goes with {lab.textbook}. {lab.note}
        </p>
      </LabsHeading>

      <LabsSection title="Activities">
        <ActivityCards
          activities={lab.activities.map(infoOf)}
          start={(id) => stepLink(lab, activityOf(lab, id) ?? lab.activities[0], 0)}
          onKey={(id) => void key.open(lab, id)}
          keyBusy={key.busy}
          signedIn={isPending ? null : Boolean(session)}
        />
        {key.problem?.code === "instructor_required" ? (
          <Message title="The keys are for instructors">
            <p>
              This account isn't set up as an instructor's yet, which we do by hand.{" "}
              <Link to="/contact" className={LINK}>
                Write to us
              </Link>{" "}
              with your name, where you teach and what.
            </p>
          </Message>
        ) : (
          key.problem && (
            <Message tone="error" title="The key didn't open">
              <p>{key.problem.message}</p>
            </Message>
          )
        )}
      </LabsSection>

      {lab.sections.map((section, i) => (
        <LabsSection key={section.title} title={section.title}>
          <div
            className={
              section.points.length === 3
                ? "grid gap-4 md:grid-cols-3"
                : "grid gap-4 md:grid-cols-2"
            }
          >
            {section.points.map((point) => (
              <Point key={point.title} title={point.title}>
                {point.text}
              </Point>
            ))}
          </div>
          {/* Assigning it, and the instrument on its own, close the page. */}
          {i === last && (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link to="/classroom/labs">
                  Assign it to a class
                  <ArrowRightIcon />
                </Link>
              </Button>
              <Button asChild variant="quiet" size="sm">
                <PageAnchor link={{ to: lab.alone.to }}>
                  {lab.alone.label}
                  <ArrowRightIcon />
                </PageAnchor>
              </Button>
            </div>
          )}
        </LabsSection>
      ))}
    </LabsPage>
  );
}
