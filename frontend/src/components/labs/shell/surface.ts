// The look every piece of a lab's interface shares, so each lab reads as one system. Change
// it here, not in a lab.

/**
 * The glass a lab's cards sit on: darker than an app's inspector (viewport/overlay.tsx), so
 * a card reads over a bright star or a crowd of them.
 */
export const LAB_SURFACE = "border border-border bg-[rgb(9_8_22/0.88)] backdrop-blur-[14px]";

/** Small mono capitals over a card's title: what the card is, such as "Question". */
export const LAB_EYEBROW =
  "font-mono text-[11px] tracking-[0.12em] text-muted-foreground uppercase";

/** A round button on the glass, 44 px across: the steps' Back, the way out on a phone. */
export const LAB_ROUND =
  "flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring";
