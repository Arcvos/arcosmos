// The dialog a picked star is seen in, over the map and nearly the window's size: a drawing
// across all of it, and a caption on a card. Up close (CloseUp.tsx) and beside the Sun
// (BesideSun.tsx) are both one of these, so they open, close and lay out alike.
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { LoaderCircleIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { insetsOf, NO_INSETS, type Insets } from "#/components/apps/viewport/insets";
import { ViewportScope } from "#/components/apps/viewport/Viewport";
import { PortalContainer, usePortalContainer } from "#/components/ui/portal-container";
import { FOCUS, GLASS } from "#/components/apps/viewport/surface";

/**
 * The dialog starts to grow by this long after it opens, ms, though its drawing may not have
 * drawn yet: on a slow GPU, that can take longer to set up.
 */
const LATEST_MS = 700;

/** The most of its opening the dialog plays in one frame, ms: two frames of a 60 Hz screen. */
const LONGEST_STEP_MS = 34;

interface Stage {
  /**
   * Fills the dialog, centered in the space the caption leaves (useViewport().insets), and
   * calls `onDrawn` once its first frame is drawn, or it can't be. Null with nothing to draw.
   */
  drawing: ((onDrawn: () => void) => React.ReactNode) | null;
  /** What's on its way, until the drawing can be drawn: "Loading the star". */
  waiting: string | null;
  title: React.ReactNode;
  /** Beside the title. */
  badge?: React.ReactNode;
  /** The caption under its title. */
  children: React.ReactNode;
}

/**
 * The dialog, and `trigger`, the button for it. It opens out of the middle of the window and
 * closes back into it (opens-from-center, styles.css).
 *
 * The map dims at the click, but the dialog is held at a point until its drawing has drawn a
 * frame. Setting WebGL up takes the GPU 40 to 200 ms, which would drop the frames it grows in,
 * and it would grow with a stand-in for the star.
 */
export function StageDialog({
  trigger,
  onOpen,
  ...stage
}: Stage & {
  trigger: React.ReactElement;
  /** Each time it opens: to ask again for what didn't load, or start the drawing afresh. */
  onOpen?: () => void;
}) {
  // In full screen, the dialog opens inside the frame, or it wouldn't show.
  const container = usePortalContainer();
  // Kept here, not by the dialog, which tells of a change only once its styles have changed.
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(true);
  const release = useCallback(() => setHeld(false), []);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!held && content.current) return playOpening(content.current);
  }, [held]);

  function onOpenChange(next: boolean) {
    setOpen(next);
    // Held as it closes too, which stops an opening that's still playing.
    setHeld(true);
    if (next) onOpen?.();
    else if (content.current) {
      // Closed while it's still growing, it closes from the size it has got to.
      const { transform } = getComputedStyle(content.current);
      const scale = transform === "none" ? 1 : new DOMMatrix(transform).a;
      content.current.style.setProperty("--open-scale", String(scale));
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal container={container}>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-open:animate-in data-open:duration-400 data-open:fade-in-0 data-closed:animate-out data-closed:duration-350 data-closed:fade-out-0" />
        <DialogPrimitive.Content
          ref={content}
          aria-describedby={undefined}
          className={cn(
            "opens-from-center fixed inset-2 z-50 overflow-hidden rounded-[18px] border border-white/10 bg-black text-foreground shadow-2xl shadow-black/60 outline-none sm:inset-6",
            // Drawn before it's seen, so the drawing doesn't fade in as the dialog grows.
            held && "[&_canvas]:transition-none",
          )}
        >
          <StageView {...stage} onReady={release} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * The dialog's inside: the drawing across all of it, centered in the space the caption leaves
 * (a column on the left, or a band across the bottom on a phone), as the apps' own
 * card leaves it.
 */
function StageView({
  drawing,
  waiting,
  title,
  badge,
  children,
  onReady,
}: Stage & {
  /** The dialog can grow: its drawing has drawn, or there's none to wait for. */
  onReady: () => void;
}) {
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

  // The drawing starts once the rest has been painted, so the map dims at the click.
  const [begun, setBegun] = useState(false);
  useEffect(() => afterPaint(() => setBegun(true)), []);
  const onDrawn = useCallback(() => void afterPaint(onReady), [onReady]);
  const blank = drawing === null;
  useEffect(() => {
    if (blank) onReady();
  }, [blank, onReady]);
  useEffect(() => {
    const timer = setTimeout(onReady, LATEST_MS);
    return () => clearTimeout(timer);
  }, [onReady]);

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
          {begun && drawing?.(onDrawn)}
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
          {waiting && (
            <p
              className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground"
              style={{ paddingLeft: insets.left, paddingBottom: insets.bottom }}
            >
              <LoaderCircleIcon className="size-4 animate-spin" />
              {waiting}
            </p>
          )}
          <div
            ref={setCaption}
            className={cn(
              GLASS,
              "absolute flex flex-col gap-2.5 rounded-[18px] p-4 sm:p-5",
              // With nothing drawn or on its way, it's all there is to see: in the middle.
              blank && !waiting
                ? "inset-x-2 top-1/2 mx-auto max-w-96 -translate-y-1/2"
                : "inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-84",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <DialogPrimitive.Title className="font-display text-2xl leading-tight font-black font-stretch-125% wrap-anywhere">
                {title}
              </DialogPrimitive.Title>
              {badge}
            </div>
            {children}
          </div>
        </div>
      </PortalContainer.Provider>
    </ViewportScope>
  );
}

/**
 * Plays the dialog's opening, which its styles keep paused, a frame at a time. The browser sets
 * up what it needs to draw the dialog as it first grows, which can hold a frame for 100 ms: left
 * to the clock, the dialog would skip to half its size. Returns how to stop it.
 */
function playOpening(dialog: HTMLElement) {
  const opening = dialog.getAnimations().find((animation) => animation.playState === "paused");
  if (!opening) return;
  const end = Number(opening.effect?.getComputedTiming().endTime ?? 0);
  let played = 0;
  let last = performance.now();
  const step = (now: number) => {
    played += Math.min(Math.max(0, now - last), LONGEST_STEP_MS);
    last = now;
    opening.currentTime = Math.min(played, end);
    if (played < end) frame = requestAnimationFrame(step);
  };
  let frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/** Calls `then` once what's rendered now is on the screen. Returns how to call it off. */
function afterPaint(then: () => void) {
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(then);
  });
  return () => cancelAnimationFrame(frame);
}
