import { useState } from "react";
import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon } from "lucide-react";
import { infoOf } from "#/components/labs/engine";
import {
  ActivityCards,
  LabsHeading,
  LabsPage,
  LabsSection,
  Point,
} from "#/components/labs/LabPages";
import { PageAnchor } from "#/components/labs/LabStep";
import { printHtml, reportDate, reportHtml } from "#/components/labs/report";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth-client";
import { activityOf, labOf, reportSource, stepLink, type Lab } from "#/lib/labs";
import { appImage } from "#/lib/share-images";
import { pageHead, siteUrl } from "#/lib/site";
import { CLASSROOM_CRUMB, breadcrumbs } from "#/lib/structured-data";
import { labKey } from "#/server/labs";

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
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  /** Prints an activity's key, or sends someone not signed in to sign in and come back. */
  async function openKey(id: string) {
    const activity = activityOf(lab, id);
    if (!activity) return;
    setKeyBusy(id);
    setKeyError(null);
    try {
      const result = await labKey({ data: { lab: lab.id, activity: id } });
      if (result.error) {
        if (result.error.code === "sign_in_required") {
          void navigate({ to: "/sign-in", search: { redirect: `/labs/${lab.id}` } });
        } else {
          setKeyError(result.error.message);
        }
        return;
      }
      printHtml(
        reportHtml({
          activity,
          source: reportSource(lab, activity),
          keys: result.data.keys,
          date: reportDate(),
        }),
      );
    } catch (err) {
      console.error(err);
      setKeyError("The key couldn't be loaded. Try again in a moment.");
    } finally {
      setKeyBusy(null);
    }
  }

  const last = lab.sections.length - 1;
  return (
    <LabsPage>
      <LabsHeading
        eyebrow={
          <>
            <Link to="/labs" className="hover:text-foreground">
              Classroom
            </Link>{" "}
            · Lab
          </>
        }
        title={lab.title}
      >
        <p>{lab.summary}</p>
        <p className="text-sm">
          Goes with {lab.textbook}. {lab.note}
        </p>
      </LabsHeading>

      <LabsSection title="Activities">
        <ActivityCards
          activities={lab.activities.map(infoOf)}
          start={(id) => stepLink(lab, activityOf(lab, id) ?? lab.activities[0], 0)}
          onKey={(id) => void openKey(id)}
          keyBusy={keyBusy}
          signedIn={isPending ? null : Boolean(session)}
        />
        {keyError && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>The key didn't open</AlertTitle>
            <AlertDescription>{keyError}</AlertDescription>
          </Alert>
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
          {/* The instrument on its own closes the page. */}
          {i === last && (
            <Button asChild variant="outline" size="sm" className="self-start">
              <PageAnchor link={{ to: lab.alone.to }}>
                {lab.alone.label}
                <ArrowRightIcon data-icon="inline-end" />
              </PageAnchor>
            </Button>
          )}
        </LabsSection>
      ))}
    </LabsPage>
  );
}
