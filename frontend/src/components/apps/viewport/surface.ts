// The look every app's interface shares: dark, neutral glass over a black sky, and buttons
// large enough to read as buttons. The search, the card, the dock and the dialogs are all made
// of these. Change the look here, not in an app.
import { cn } from "cn";

/** The glass every piece sits on: dark enough to read over a crowd of stars. */
export const GLASS =
  "border border-white/10 bg-[rgb(10_11_16/0.88)] shadow-[0_18px_50px_rgb(0_0_0/0.55)] backdrop-blur-lg";

/** A picture's lower edge, sinking into the glass under it. */
export const FADE_TO_GLASS = "bg-linear-to-t from-[rgb(10_11_16)] to-transparent";

/** What opens from a button: the same glass, opaque enough to read over the card. */
export const MENU = cn(GLASS, "z-50 rounded-2xl bg-[rgb(16_17_23/0.97)] text-foreground ring-0");

/** What every button does on focus. */
export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A button of words on the glass: "Cancel", "Download as CSV". */
export const PLAIN_BUTTON = cn(
  FOCUS,
  "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-white/15 bg-white/7 px-4 text-sm font-semibold transition-colors hover:bg-white/14 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
);

/** A small button of words on a page: an example to try, a name that may have been meant. */
export const CHIP = cn(
  FOCUS,
  "inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/15 bg-white/7 px-3 text-[13px] font-semibold text-foreground/85 transition-colors hover:bg-white/14 hover:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
);

/** Over PLAIN_BUTTON or CHIP: the one thing most worth doing, in purple. */
export const MAIN = "border-transparent bg-nebula text-foreground hover:bg-[#6a3cf0]";

/** Over PLAIN_BUTTON or CHIP: the thing least worth doing, its words alone. */
export const QUIET =
  "border-transparent bg-transparent text-muted-foreground hover:text-foreground";

/** A square button of one icon, beside a control: − and + at a slider's ends. */
export const ICON_BUTTON = cn(
  FOCUS,
  "flex size-9.5 shrink-0 items-center justify-center rounded-[10px] border border-white/15 bg-white/7 transition-colors hover:bg-white/14 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4.5",
);

/** A button that is a row of a list: a name, and what it is at the right. */
export const ROW_BUTTON = cn(
  FOCUS,
  "flex min-h-9.5 w-full min-w-0 items-center justify-between gap-3 rounded-[10px] px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/7 aria-expanded:bg-white/10 aria-pressed:bg-white/10",
);

/** A button that reads as a link, in a line of text or a table: "Change". */
export const LINK_BUTTON = cn(
  FOCUS,
  "rounded-sm text-left font-medium text-nebula-soft underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50",
);

/** A round button in a card's corner: clear the pick, hide the card. */
export const ROUND_BUTTON = cn(
  FOCUS,
  "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/20 [&_svg]:size-5",
);

/** A search box over the visual, or at the top of a page with none. */
export const SEARCH_BOX = cn(
  GLASS,
  "h-12 rounded-xl pr-1.5 dark:bg-[rgb(10_11_16/0.88)]",
  // 16px on a phone: under that, iOS zooms the page when the box takes the focus.
  "[&_input]:text-base md:[&_input]:text-[15px]",
  "[&_[data-align=inline-start]]:pl-4 [&_[data-slot=input-group-control]]:pl-2.5",
);

/** A search box's submit: the arrow at its end. */
export const SEARCH_SUBMIT =
  "size-9 rounded-lg bg-transparent text-nebula-soft hover:bg-white/10 [&_svg]:size-5";

/** A label or an arrow on the visual itself: a lighter glass, for a few words. */
export const LABEL_GLASS = "rounded-md bg-background/55 backdrop-blur-sm";

/**
 * Text straight on the visual, with no glass behind it. A filter over all of it, not a text
 * shadow: each line's shadow would darken the line above.
 */
export const ON_THE_SKY =
  "[filter:drop-shadow(0_0_2px_#000)_drop-shadow(0_0_5px_#000)_drop-shadow(0_0_10px_rgb(0_0_0/0.8))]";
