// A picked star up close: its portrait, as the object lookup draws it, in a dialog over the
// map. The portrait is drawn from GET /objects/{id} and its classifications (starCloseUp),
// asked for when the dialog first opens.
import { useEffect, useMemo, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon, TelescopeIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { catalogShortName } from "#/components/apps/format";
import type { Classification } from "#/components/apps/lookup/types";
import { TypeBadge } from "#/components/apps/parts";
import { PortraitCanvas, PortraitCaption } from "#/components/apps/portrait/ObjectPortrait";
import { portraitOf } from "#/components/apps/portrait/portrait";
import { insetsOf, NO_INSETS, type Insets } from "#/components/apps/viewport/insets";
import { SURFACE } from "#/components/apps/viewport/overlay";
import { ViewportScope } from "#/components/apps/viewport/Viewport";
import { Button } from "#/components/ui/button";
import { PortalContainer, usePortalContainer } from "#/components/ui/portal-container";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { starCloseUp } from "#/server/gaia";
import type { ObjectBody } from "./types";

type CloseUp =
  | { id: string; status: "pending" }
  | { id: string; status: "error"; message: string }
  | { id: string; status: "found"; body: ObjectBody; classifications: Classification[] };

/**
 * "See it up close", for a pick card's actions: opens the star's portrait in a dialog over
 * the map. What it fetched is kept while the card shows the same object.
 */
export function CloseUpButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [closeUp, setCloseUp] = useState<CloseUp | null>(null);
  // In full screen, the dialog opens inside the frame, or it wouldn't show.
  const container = usePortalContainer();
  const current = closeUp?.id === id ? closeUp : null;

  function load() {
    setCloseUp({ id, status: "pending" });
    starCloseUp({ data: { id } })
      .then(({ object, classifications }) => {
        setCloseUp((c) => {
          if (c?.id !== id) return c;
          if ("error" in object) return { id, status: "error", message: object.error.message };
          return {
            id,
            status: "found",
            body: object,
            classifications: "error" in classifications ? [] : classifications.data,
          };
        });
      })
      .catch((error: unknown) => {
        console.error(error);
        setCloseUp((c) =>
          c?.id === id
            ? { id, status: "error", message: "The app couldn't reach the Arcosmos API." }
            : c,
        );
      });
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && (current === null || current.status === "error")) load();
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>
        <Button variant="secondary" size="xs">
          <TelescopeIcon data-icon="inline-start" />
          See it up close
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-2 z-50 overflow-hidden rounded-xl border border-border/70 bg-black text-foreground shadow-2xl shadow-black/60 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 sm:inset-6"
        >
          <CloseUpView closeUp={current} />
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
function CloseUpView({ closeUp }: { closeUp: CloseUp | null }) {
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

  const found = closeUp?.status === "found" ? closeUp : null;
  // Memoized: a new portrait object would restart its WebGL scene.
  const portrait = useMemo(
    () =>
      found &&
      portraitOf(found.body.data, found.classifications, (id) =>
        catalogShortName(id, found.body.metadata.catalogs),
      ),
    [found],
  );
  const object = found?.body.data;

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
          <DialogPrimitive.Close asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn(SURFACE, "absolute top-3 right-3 z-10 rounded-full")}
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
          {(closeUp === null || closeUp.status === "pending") && (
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
              SURFACE,
              "absolute inset-x-2 bottom-2 flex flex-col gap-2 p-4 sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-80",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <DialogPrimitive.Title className="font-heading text-lg font-medium">
                {object ? object.canonical_name : "Up close"}
              </DialogPrimitive.Title>
              {object && <TypeBadge type={object.object_type} />}
            </div>
            {closeUp?.status === "error" && (
              <p className="text-sm text-muted-foreground">{closeUp.message}</p>
            )}
            {object && portrait && <PortraitCaption portrait={portrait} />}
            {object && !portrait && (
              <p className="text-sm text-muted-foreground">
                There's no illustration of this kind of object yet: the portraits cover stars,
                neutron stars and black holes.
              </p>
            )}
            {object && (
              <div className="pt-1">
                {/* As the pick cards' LookupLink, which this file can't import: they import it. */}
                <Button asChild variant="outline" size="xs">
                  <Link {...objectLink(idPath({ id: object.id }))}>
                    Every value
                    <ArrowRightIcon data-icon="inline-end" />
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </div>
      </PortalContainer.Provider>
    </ViewportScope>
  );
}
