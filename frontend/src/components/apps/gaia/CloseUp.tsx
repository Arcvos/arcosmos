// A picked star's portrait, as the object lookup draws it: on its card (StarCard.tsx), and up
// close in a dialog over the map. Both, and the star beside the Sun (BesideSun.tsx), are drawn
// from GET /objects/{id} and its classifications, asked for once, as the star is picked
// (useCloseUp).
import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { cn } from "cn";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName } from "#/components/apps/format";
import { TypeBadge } from "#/components/apps/parts";
import {
  besideSunOf,
  useStarObject,
  type Answer,
  type BesideSun,
} from "#/components/apps/pick/starObject";
import { PortraitCanvas, PortraitCaption } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { portraitWithEstimate, type Estimate } from "#/components/apps/portrait/estimate";
import type { Portrait } from "#/components/apps/portrait/portrait";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { starCloseUp } from "#/server/gaia";
import { StageDialog } from "./StageDialog";
import { PLAIN_BUTTON } from "#/components/apps/viewport/surface";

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
  /** The star as it's drawn beside the Sun, where it has a radius: whether that's offered. */
  besideSun: BesideSun;
  /** The Sun, for a star offered beside it. */
  sun: Answer | null;
  /** The calls made, for the page's list of them. */
  calls: ApiCall[];
  /** Asks again for what didn't load. */
  retry: () => void;
}

/**
 * The portrait of the picked star's object (`id`), and for a star that can be drawn beside the
 * Sun, the Sun's object (`sunId`), asked for once.
 */
export function useCloseUp(id: string | null, sunId: string): CloseUp {
  const star = useStarObject(starCloseUp, id, "Portrait");
  const { answer } = star;
  // Memoized: a new star beside the Sun would restart the drawing of the two.
  const besideSun = useMemo(() => besideSunOf(id, answer), [id, answer]);
  const offered = besideSun !== null && besideSun !== "pending";
  const sun = useStarObject(starCloseUp, offered ? sunId : null, "Sun");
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
    besideSun,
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
