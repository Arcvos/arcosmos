// A picked star's portrait, as the object lookup draws it: on its card (StarCard.tsx), and up
// close in a dialog over the map. Both, and the star beside the Sun (BesideSun.tsx), are drawn
// from GET /objects/{id} and its classifications, asked for once, as the star is picked
// (useCloseUp).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName } from "#/components/apps/format";
import { TypeBadge } from "#/components/apps/parts";
import { PortraitCanvas, PortraitCaption } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { portraitWithEstimate, type Estimate } from "#/components/apps/portrait/estimate";
import type { Portrait } from "#/components/apps/portrait/portrait";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { starCloseUp } from "#/server/gaia";
import { StageDialog } from "./StageDialog";
import { PLAIN_BUTTON } from "#/components/apps/viewport/surface";
import type { ClassificationsBody, ObjectBody } from "./types";

/** What asking for an object and its classifications came to. */
export type Answer =
  | { id: string; status: "pending" }
  | { id: string; status: "error"; message: string }
  | { id: string; status: "found"; body: ObjectBody; classifications: ClassificationsBody };

/** A picked star's portrait, and how asking for it is going. */
export interface CloseUp {
  answer: Answer | null;
  /**
   * Null until it's known, or for a kind of object the portraits don't cover. Drawn by the
   * estimate, where there is one.
   */
  portrait: Portrait | null;
  /** What it likely is, where no type is published (portrait/estimate.ts). */
  estimate: Estimate | null;
  /** The Sun, for a star offered beside it. */
  sun: Answer | null;
  /** The calls made, for the page's list of them. */
  calls: ApiCall[];
  /** Asks again for what didn't load. */
  retry: () => void;
}

/**
 * An object and its classifications, asked for whenever `id` changes, and kept while it's
 * null. Its calls are listed by `label`.
 */
function useAnswer(id: string | null, label: string) {
  const [held, setHeld] = useState<{ answer: Answer; calls: ApiCall[] } | null>(null);
  const [tries, setTries] = useState(0);
  const heldRef = useRef(held);
  heldRef.current = held;

  useEffect(() => {
    const last = heldRef.current?.answer;
    if (id === null || (last?.id === id && last.status === "found")) return;
    let live = true;
    setHeld({ answer: { id, status: "pending" }, calls: [] });
    starCloseUp({ data: { id } })
      .then(({ object, classifications }) => {
        if (!live) return;
        setHeld({
          answer:
            "error" in object
              ? { id, status: "error", message: object.error.message }
              : { id, status: "found", body: object, classifications },
          calls: [
            { label, path: `/objects/${id}`, body: object },
            {
              label: `${label} types`,
              path: `/objects/${id}/classifications`,
              body: classifications,
            },
          ],
        });
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!live) return;
        const message = "The app couldn't reach the Arcosmos API.";
        setHeld({ answer: { id, status: "error", message }, calls: [] });
      });
    return () => {
      live = false;
    };
  }, [id, label, tries]);

  // The last one's, until the effect above asks for this one's.
  const current = held?.answer.id === id ? held : null;
  const answer = current?.answer ?? null;
  return {
    answer,
    calls: current?.calls ?? [],
    retry: () => {
      if (answer?.status === "error") setTries((n) => n + 1);
    },
  };
}

/**
 * The portrait of the picked star's object (`id`), and for a star offered beside the Sun, the
 * Sun's object (`sunId`), asked for once.
 */
export function useCloseUp(id: string | null, sunId: string | null): CloseUp {
  const star = useAnswer(id, "Portrait");
  const sun = useAnswer(sunId, "Sun");
  const { answer } = star;
  // Memoized: a new portrait object would restart its WebGL scene.
  const { portrait, estimate } = useMemo(() => {
    if (answer?.status !== "found") return { portrait: null, estimate: null };
    const { body, classifications } = answer;
    return portraitWithEstimate(
      body.data,
      "error" in classifications ? [] : classifications.data,
      (catalog) => catalogShortName(catalog, body.metadata.catalogs),
    );
  }, [answer]);
  return {
    answer,
    portrait,
    estimate,
    sun: sun.answer,
    calls: [...star.calls, ...sun.calls],
    retry: () => {
      star.retry();
      sun.retry();
    },
  };
}

/** The star's portrait in a dialog nearly the window's size. `children` is the button for it. */
export function CloseUpDialog({
  closeUp: { answer, portrait, estimate, retry },
  children,
}: {
  closeUp: CloseUp;
  children: React.ReactElement;
}) {
  const object = answer?.status === "found" ? answer.body.data : null;
  return (
    <StageDialog
      trigger={children}
      onOpen={retry}
      drawing={
        object && portrait
          ? (onDrawn) => (
              <PortraitCanvas
                key={object.id}
                portrait={portrait}
                objectId={object.id}
                overPage={false}
                onDrawn={onDrawn}
              />
            )
          : null
      }
      waiting={answer === null || answer.status === "pending" ? "Loading the star" : null}
      title={object ? object.canonical_name : "Up close"}
      badge={object && <TypeBadge type={object.object_type} />}
    >
      {answer?.status === "error" && (
        <p className="text-sm text-muted-foreground">{answer.message}</p>
      )}
      {object && portrait && (
        <PortraitCaption
          portrait={portrait}
          badge={estimate && <EstimateBadge estimate={estimate} />}
        />
      )}
      {object && !portrait && (
        <p className="text-sm text-muted-foreground">
          There's no illustration of this kind of object yet: the portraits cover stars, neutron
          stars and black holes.
        </p>
      )}
      {object && (
        <Link {...objectLink(idPath({ id: object.id }))} className={cn(PLAIN_BUTTON, "mt-1 gap-2")}>
          Full page
          <ArrowRightIcon className="size-4" />
        </Link>
      )}
    </StageDialog>
  );
}
