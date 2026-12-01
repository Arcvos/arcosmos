import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon } from "lucide-react";
import { infoOf } from "#/components/labs/engine";
import {
  ActivityCards,
  LabsHeading,
  LabsPage,
  LabsSection,
  Point,
} from "#/components/labs/LabPages";
import { printHtml, reportDate, reportHtml } from "#/components/labs/report";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { ACTIVITIES, HR_LAB, activityOf } from "#/labs/hr/activities";
import { reportSource, stepLink } from "#/labs/hr/links";
import { authClient } from "#/lib/auth-client";
import { labKey } from "#/server/labs";

export const Route = createFileRoute("/labs/hr/")({
  head: () => ({
    meta: [
      { title: "H–R diagram lab | Classroom | Arcosmos" },
      {
        name: "description",
        content:
          "A lab on the Hertzsprung–Russell diagram for introductory astronomy, with OpenStax Astronomy 2e chapters 18 and 19: three activities on the real diagram of the stars near the Sun, with checked answers, a report and an instructor's key.",
      },
    ],
  }),
  component: HrLabPage,
});

const ACTIVITY_INFO = ACTIVITIES.map(infoOf);

function HrLabPage() {
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  /** Prints an activity's key, or sends someone not signed in to sign in and come back. */
  async function openKey(id: string) {
    const activity = activityOf(id);
    if (!activity) return;
    setKeyBusy(id);
    setKeyError(null);
    try {
      const result = await labKey({ data: { lab: HR_LAB.id, activity: id } });
      if (result.error) {
        if (result.error.code === "sign_in_required") {
          void navigate({ to: "/sign-in", search: { redirect: "/labs/hr" } });
        } else {
          setKeyError(result.error.message);
        }
        return;
      }
      printHtml(
        reportHtml({
          activity,
          source: reportSource(activity),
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
        title={HR_LAB.title}
      >
        <p>{HR_LAB.summary}</p>
        <p className="text-sm">
          Goes with {HR_LAB.textbook}. Each activity takes 15 to 20 minutes, and they can be
          assigned separately.
        </p>
      </LabsHeading>

      <LabsSection title="Activities">
        <ActivityCards
          activities={ACTIVITY_INFO}
          start={(id) => stepLink(activityOf(id) ?? ACTIVITIES[0], 0)}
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

      <LabsSection title="What students do">
        <div className="grid gap-4 md:grid-cols-3">
          <Point title="Predict, then look">
            A student commits to a number first: what share of nearby stars is fainter than the Sun?
            The page then counts it, from every star on the diagram.
          </Point>
          <Point title="Work on the diagram itself">
            They draw a box around the white dwarfs, pick out a giant, and read a star's size from
            the lines of constant radius. The page checks what they selected.
          </Point>
          <Point title="Hand in a report">
            The last step is a report of every question, their answer and how it came out, to print
            or save as a PDF. Nothing is sent or stored by Arcosmos.
          </Point>
        </div>
      </LabsSection>

      <LabsSection title="For instructors">
        <div className="grid gap-4 md:grid-cols-2">
          <Point title="Assign it with a link">
            Send students an activity's link, or the link to any one step: it opens the diagram
            exactly as that step sets it. There is nothing to install and no student account.
          </Point>
          <Point title="The key">
            Each activity's key gives every step's full answer and how the page checks it, with the
            tolerance where there is one. It opens for anyone signed in.
          </Point>
        </div>
        <Button asChild variant="outline" size="sm" className="self-start">
          <Link to={HR_LAB.instrument}>
            The diagram on its own
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
        </Button>
      </LabsSection>
    </LabsPage>
  );
}
