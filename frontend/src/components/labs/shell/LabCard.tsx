// The step's card: what to look at and the question, floating over the drawing on a wider
// screen, a sheet across the bottom on a phone. A lab has one card at a time, so a step's
// controls go in it, not in a card of their own.
import { cn } from "cn";
import { useLabPiece, useShort, useWide } from "./LabFrame";
import { LAB_EYEBROW, LAB_SURFACE } from "./surface";

/**
 * Where the card sits from a wider screen up: the bottom left, as the scale of the universe
 * has it, the bottom right, or the top right under the steps (`LabSteps` placed `right`),
 * over a chart whose lower left holds data. A report that stands over the drawing is in the
 * `center`, and wider.
 */
export type CardPlace = "bottom-left" | "bottom-right" | "top-right" | "center";

const PLACES: Record<CardPlace, string> = {
  "bottom-left": "md:left-6 md:bottom-6 md:max-h-[calc(100%-7.5rem)]",
  "bottom-right": "md:right-6 md:bottom-6 md:max-h-[calc(100%-7.5rem)]",
  "top-right":
    "short:top-18 short:left-auto short:w-1/2 short:max-h-none md:right-[4.5rem] md:top-22 md:bottom-auto md:max-h-[calc(100%-7rem)]",
  center:
    "md:left-1/2 md:top-22 md:bottom-auto md:w-xl md:max-h-[calc(100%-7rem)] md:-translate-x-1/2",
};

/**
 * The card, `label` naming it for assistive technology. On a phone it reserves the bottom
 * of the frame, and the drawing is drawn above it; it scrolls if it holds more than half
 * the screen. In a window too short for that (`useShort`), the card at the top right takes the
 * right half instead.
 */
export function LabCard({
  label,
  eyebrow,
  place = "bottom-left",
  className,
  children,
}: {
  label: string;
  /** Small capitals over it: "Question", "Task". */
  eyebrow?: React.ReactNode;
  place?: CardPlace;
  className?: string;
  children: React.ReactNode;
}) {
  const wide = useWide();
  const beside = useShort() && place === "top-right";
  const piece = useLabPiece(wide ? null : beside ? "right" : "bottom");
  return (
    <section
      ref={piece}
      aria-label={label}
      // Takes the focus as a step opens (useStepFocus), and reads its number and title.
      tabIndex={-1}
      // Each new page starts it at its top (scrollToTopSelectors in router.tsx).
      data-step-words
      className={cn(
        LAB_SURFACE,
        "absolute inset-x-2 bottom-2 z-20 flex max-h-[55%] flex-col gap-3 overflow-y-auto rounded-xl p-4 outline-none scrollbar-thin focus-visible:ring-2 focus-visible:ring-ring md:inset-x-auto md:w-100 md:rounded-lg",
        PLACES[place],
        className,
      )}
    >
      {eyebrow && <span className={LAB_EYEBROW}>{eyebrow}</span>}
      {children}
    </section>
  );
}
