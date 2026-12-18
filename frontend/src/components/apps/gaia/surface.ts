// The look the Gaia viewer's interface shares: dark, neutral glass over a black sky, and
// buttons large enough to read as buttons. The other apps' inspector has its own
// (viewport/overlay.tsx).
import { cn } from "cn";

/** The glass its pieces sit on: dark enough to read over a crowd of stars. */
export const GLASS =
  "border border-white/10 bg-[rgb(10_11_16/0.88)] shadow-[0_18px_50px_rgb(0_0_0/0.55)] backdrop-blur-lg";

/** What every button here does on focus. */
export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A button of words on the glass: "Cancel", "Done". */
export const PLAIN_BUTTON = cn(
  FOCUS,
  "inline-flex h-10 items-center justify-center rounded-[10px] border border-white/15 bg-white/7 px-4 text-sm font-semibold transition-colors hover:bg-white/14",
);
