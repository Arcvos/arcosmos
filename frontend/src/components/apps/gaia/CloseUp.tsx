// A picked star's portrait, as the object lookup draws it: on its card (StarCard.tsx), and up
// close in a dialog over the map. Both are drawn from GET /objects/{id} and its
// classifications, asked for once, as the star is picked (useCloseUp).
import { useEffect, useMemo, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName } from "#/components/apps/format";
import type { Classification } from "#/components/apps/lookup/types";
import { TypeBadge } from "#/components/apps/parts";
import { PortraitCanvas, PortraitCaption } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { portraitWithEstimate, type Estimate } from "#/components/apps/portrait/estimate";
import type { Portrait } from "#/components/apps/portrait/portrait";
import { insetsOf, NO_INSETS, type Insets } from "#/components/apps/viewport/insets";
import { ViewportScope } from "#/components/apps/viewport/Viewport";
import { PortalContainer, usePortalContainer } from "#/components/ui/portal-container";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { starCloseUp } from "#/server/gaia";
import { FOCUS, GLASS, PLAIN_BUTTON } from "./surface";
import type { ObjectBody } from "./types";

type Answer =
  | { id: string; status: "pending" }
  | { id: string; status: "error"; message: string }
  | { id: string; status: "found"; body: ObjectBody; classifications: Classification[] };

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
  /** The calls made, for the page's list of them. */
  calls: ApiCall[];
  /** Asks again, after an error. */
  retry: () => void;
}

/** The portrait of the picked star's object (`id`), asked for whenever that changes. */
export function useCloseUp(id: string | null): CloseUp {
  const [held, setHeld] = useState<{ answer: Answer; calls: ApiCall[] } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (id === null) return;
    let live = true;
    setHeld({ answer: { id, status: "pending" }, calls: [] });
    starCloseUp({ data: { id } })
      .then(({ object, classifications }) => {
        if (!live) return;
        setHeld({
          answer:
            "error" in object
              ? { id, status: "error", message: object.error.message }
              : {
                  id,
                  status: "found",
                  body: object,
                  classifications: "error" in classifications ? [] : classifications.data,
                },
          calls: [
            { label: "Portrait", path: `/objects/${id}`, body: object },
            {
              label: "Portrait types",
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
  }, [id, tries]);

  // The last star's, until the effect above asks for this one's.
  const current = held?.answer.id === id ? held : null;
  const answer = current?.answer ?? null;
  // Memoized: a new portrait object would restart its WebGL scene.
  const { portrait, estimate } = useMemo(() => {
    if (answer?.status !== "found") return { portrait: null, estimate: null };
    const { body, classifications } = answer;
    return portraitWithEstimate(body.data, classifications, (catalog) =>
      catalogShortName(catalog, body.metadata.catalogs),
    );
  }, [answer]);
  return {
    answer,
    portrait,
    estimate,
    calls: current?.calls ?? [],
    retry: () => setTries((n) => n + 1),
  };
}

/** The star's portrait in a dialog nearly the window's size. `children` is the button for it. */
export function CloseUpDialog({
  closeUp,
  children,
}: {
  closeUp: CloseUp;
  children: React.ReactElement;
}) {
  const [open, setOpen] = useState(false);
  // In full screen, the dialog opens inside the frame, or it wouldn't show.
  const container = usePortalContainer();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && closeUp.answer?.status === "error") closeUp.retry();
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>{children}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-2 z-50 overflow-hidden rounded-[18px] border border-white/10 bg-black text-foreground shadow-2xl shadow-black/60 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 sm:inset-6"
        >
          <CloseUpView closeUp={closeUp} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * The dialog's inside: the portrait across all of it, centered in the space the caption
 * leaves (a column on the left, or a band across the bottom on a phone), as the lookup's
 * inspector leaves it.
 */
function CloseUpView({ closeUp: { answer, portrait, estimate } }: { closeUp: CloseUp }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [caption, setCaption] = useState<HTMLDivElement | null>(null);
  const [insets, setInsets] = useState<Insets>(NO_INSETS);

  useEffect(() => {
    if (!frame) return;
    const measure = () => {
      const next = insetsOf(
        { width: frame.clientWidth, height: frame.clientHeight },
        caption && {
          left: caption.offsetLeft,
          top: caption.offsetTop,
          right: caption.offsetLeft + caption.offsetWidth,
          bottom: caption.offsetTop + caption.offsetHeight,
        },
      );
      setInsets((prev) =>
        prev.top === next.top &&
        prev.right === next.right &&
        prev.bottom === next.bottom &&
        prev.left === next.left
          ? prev
          : next,
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(frame);
    if (caption) resize.observe(caption);
    return () => resize.disconnect();
  }, [frame, caption]);

  const object = answer?.status === "found" ? answer.body.data : null;

  return (
    <ViewportScope
      value={{
        fullscreen: false,
        insets,
        toggleFullscreen: () => {},
        exitFullscreen: () => false,
      }}
    >
      {/* The caption's tooltips open inside the dialog, above it. */}
      <PortalContainer.Provider value={frame}>
        <div ref={setFrame} className="absolute inset-0">
          {object && portrait && (
            <PortraitCanvas
              key={object.id}
              portrait={portrait}
              objectId={object.id}
              overPage={false}
            />
          )}
          {/* First, so it takes the focus when the dialog opens, not the caption's hint. */}
          <DialogPrimitive.Close
            aria-label="Close"
            className={cn(
              GLASS,
              FOCUS,
              "absolute top-3 right-3 z-10 flex size-11 items-center justify-center rounded-full transition-colors hover:bg-white/14",
            )}
          >
            <XIcon className="size-5" />
          </DialogPrimitive.Close>
          {(answer === null || answer.status === "pending") && (
            <p
              className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
              style={{
                paddingLeft: insets.left,
                paddingBottom: insets.bottom,
              }}
            >
              <LoaderCircleIcon className="size-4 animate-spin" />
              Loading the star
            </p>
          )}
          <div
            ref={setCaption}
            className={cn(
              GLASS,
              "absolute inset-x-2 bottom-2 flex flex-col gap-2.5 rounded-[18px] p-4 sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-84 sm:p-5",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <DialogPrimitive.Title className="font-display text-2xl leading-tight font-black font-stretch-125% wrap-anywhere">
                {object ? object.canonical_name : "Up close"}
              </DialogPrimitive.Title>
              {object && <TypeBadge type={object.object_type} />}
            </div>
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
                There's no illustration of this kind of object yet: the portraits cover stars,
                neutron stars and black holes.
              </p>
            )}
            {object && (
              <Link
                {...objectLink(idPath({ id: object.id }))}
                className={cn(PLAIN_BUTTON, "mt-1 gap-2")}
              >
                Full page
                <ArrowRightIcon className="size-4" />
              </Link>
            )}
          </div>
        </div>
      </PortalContainer.Provider>
    </ViewportScope>
  );
}
