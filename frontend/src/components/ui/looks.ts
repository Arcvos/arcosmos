// The looks the whole site is made of: its surfaces, its buttons and its links, as class names.
// Dark, neutral glass over a black sky, and buttons large enough to read as buttons. The
// components in this folder are built from these, and an element that isn't one of them (a link,
// a <summary>) takes one of these. Change a look here, never on a page or in an app. Their
// colors, sizes and corners are named in styles.css, and DESIGN.md says which to use when.
import { cn } from "cn";

/** What every button, link and field does on focus. */
export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

// --- Surfaces -------------------------------------------------------------------------------

/** A card on a page: its values, its form, its table. <Card> is this with its padding. */
export const PANEL = "rounded-2xl border bg-card text-card-foreground";

/** A card that is a link: an app, a guide, a source. <LinkCard> lays one out. */
export const LINK_PANEL = cn(
  FOCUS,
  PANEL,
  "group flex w-full min-w-0 transition-colors hover:border-white/25 hover:bg-popover",
);

/** A box set into a card or a page: code, a citation, a key to copy. */
export const WELL = "rounded-xl border bg-black/30";

/** The glass every piece over a drawing sits on: dark enough to read over a crowd of stars. */
export const GLASS =
  "border border-border bg-glass/88 shadow-[0_18px_50px_rgb(0_0_0/0.55)] backdrop-blur-lg";

/** A picture's lower edge, sinking into the glass under it. */
export const FADE_TO_GLASS = "bg-linear-to-t from-glass to-transparent";

/** What opens from a button: the same glass, opaque enough to read over a card. */
export const MENU = cn(GLASS, "z-50 rounded-xl bg-popover/97 text-foreground ring-0");

/** One row of a MENU. */
export const MENU_ROW =
  "rounded-lg px-3 py-2 text-sm leading-snug outline-none transition-colors hover:bg-muted focus:bg-muted";

/** A label or an arrow on a drawing itself: a lighter glass, for a few words. */
export const LABEL_GLASS = "rounded-md bg-background/55 backdrop-blur-sm";

/**
 * Text straight on a drawing, with no glass behind it. A filter over all of it, not a text
 * shadow: each line's shadow would darken the line above.
 */
export const ON_THE_SKY =
  "[filter:drop-shadow(0_0_2px_#000)_drop-shadow(0_0_5px_#000)_drop-shadow(0_0_10px_rgb(0_0_0/0.8))]";

/** The square an icon sits in, beside a name: an app's, a key's. <IconTile> is this. */
export const ICON_TILE =
  "flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-nebula-soft [&_svg]:size-5";

// --- Buttons --------------------------------------------------------------------------------
// One shape in four weights and four sizes. <Button> takes them as `variant` and `size`; the
// constants under them are the pairs the apps use on elements of their own.

/** What every button of words is. */
export const BUTTON = cn(
  FOCUS,
  "inline-flex items-center justify-center gap-2 rounded-lg border font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
);

/** How much a button asks to be pressed. One MAIN to a card or a page. */
export const WEIGHT = {
  /** The one thing most worth doing, in purple. */
  main: "border-transparent bg-nebula text-foreground hover:bg-nebula-deep",
  /** Anything else worth doing. */
  plain: "border-input bg-muted text-foreground hover:bg-accent",
  /** The thing least worth doing, its words alone. */
  quiet:
    "border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
  /** What can't be undone, asked once more. */
  danger: "border-destructive/40 bg-destructive/15 text-destructive hover:bg-destructive/25",
} as const;

/** How large a button of words is. */
export const SIZE = {
  /** In a card's corner or a line of text: an example to try. */
  sm: "h-9 gap-1.5 px-3 text-xs",
  md: "h-10 px-4 text-sm",
  /** A page's own buttons, and a form's, as tall as its fields. */
  lg: "h-11 px-5 text-sm",
  /** The home page's one. */
  xl: "h-12 px-6 text-md",
} as const;

/** A button of words on the glass: "Cancel", "Download as CSV". */
export const PLAIN_BUTTON = cn(BUTTON, WEIGHT.plain, SIZE.md);

/** A small button of words on a page: an example to try, a name that may have been meant. */
export const CHIP = cn(BUTTON, WEIGHT.plain, SIZE.sm, "text-foreground/85 hover:text-foreground");

/** Over PLAIN_BUTTON or CHIP: the one thing most worth doing, in purple. */
export const MAIN = WEIGHT.main;

/** Over PLAIN_BUTTON or CHIP: the thing least worth doing, its words alone. */
export const QUIET = WEIGHT.quiet;

/** A square button of one icon, beside a control: − and + at a slider's ends. */
export const ICON_BUTTON = cn(
  FOCUS,
  "flex size-9.5 shrink-0 items-center justify-center rounded-lg border border-input bg-muted transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4.5",
);

/** A round button in a card's corner: clear the pick, hide the card, copy. */
export const ROUND_BUTTON = cn(
  FOCUS,
  "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/20 [&_svg]:size-5",
);

/** A button or a link that is a row of a list: a name, and what it is at the right. */
export const ROW_BUTTON = cn(
  FOCUS,
  "flex min-h-9.5 w-full min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted aria-expanded:bg-secondary aria-pressed:bg-secondary aria-[current=true]:bg-secondary",
);

// --- Links ----------------------------------------------------------------------------------

/**
 * A link in a line of text. In a paragraph it is underlined, since its color alone isn't enough
 * to tell it from the words around it; in a table or on its own its place says what it is.
 */
export const LINK =
  "rounded-sm text-nebula-soft underline-offset-4 transition-colors hover:text-foreground hover:underline in-[p]:underline in-[p]:decoration-nebula-soft/60 in-[p]:hover:decoration-current";

/** A button that reads as a link, in a line of text or a table: "Change". */
export const LINK_BUTTON = cn(FOCUS, LINK, "text-left font-semibold disabled:opacity-50");

// --- Fields ---------------------------------------------------------------------------------

/**
 * A field to type in. 16px on a phone: under that, iOS zooms the page when one takes the focus.
 * <Input> and <Textarea> are this.
 */
export const FIELD =
  "w-full min-w-0 rounded-lg border border-input bg-white/5 px-3.5 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/40 md:text-md";

/** A search box over a drawing, or at the top of a page with none. */
export const SEARCH_BOX = cn(
  GLASS,
  "h-12 rounded-xl pr-1.5",
  "[&_input]:text-base md:[&_input]:text-md",
  "[&_[data-align=inline-start]]:pl-4 [&_[data-slot=input-group-control]]:pl-2.5",
);

/** A search box's submit: the arrow at its end. */
export const SEARCH_SUBMIT =
  "size-9 rounded-lg bg-transparent text-nebula-soft hover:bg-secondary [&_svg]:size-4";
