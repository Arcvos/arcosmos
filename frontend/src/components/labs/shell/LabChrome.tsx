// The top corners every lab has, which the layout draws (routes/_lab.tsx): the way out, with
// the lab's name, and full screen.
import { ChevronLeftIcon, MaximizeIcon, MinimizeIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { PageAnchor } from "#/components/labs/LabStep";
import { useLabPiece, useLabShell } from "./LabFrame";
import type { LabShellInfo } from "./route";
import { LAB_ROUND, LAB_SURFACE } from "./surface";

/**
 * The way out, top left: a pill back to the page the lab came from, and the lab's name
 * beside it on a wide screen; on a phone, a round ✕. Answers stay in the tab (useAnswers),
 * so leaving loses nothing.
 */
export function LabExit({ title, tag, exit }: LabShellInfo) {
  const piece = useLabPiece();
  return (
    <div
      ref={piece}
      // No farther than the steps pill, wherever it is (LabFrame): a long name gives way.
      className="absolute top-4 left-2 z-20 flex items-center gap-3 md:top-[1.375rem] md:left-4 md:max-w-(--lab-exit)"
    >
      <PageAnchor
        link={exit.link}
        aria-label={`Leave the lab, back to ${exit.label}`}
        title="Leave the lab. Your answers are kept while this tab stays open."
        className={cn(
          LAB_SURFACE,
          LAB_ROUND,
          "text-foreground transition-colors hover:bg-[rgb(20_16_44/0.92)] md:w-auto md:min-w-0 md:shrink md:gap-1.5 xl:shrink-0 md:pr-4 md:pl-2.5",
        )}
      >
        <XIcon className="size-4.5 md:hidden" />
        <ChevronLeftIcon className="hidden size-4 shrink-0 md:block" />
        <span className="hidden truncate text-sm font-semibold md:inline">{exit.label}</span>
      </PageAnchor>
      <span className="hidden min-w-0 items-center gap-2 xl:flex">
        <span className="max-w-40 truncate text-xs font-semibold text-muted-foreground">
          {title}
        </span>
        {tag && (
          <span className="shrink-0 rounded-full border border-nebula/40 bg-nebula/15 px-2 py-0.5 text-2xs font-medium text-nebula-soft">
            {tag}
          </span>
        )}
      </span>
    </div>
  );
}

/** Full screen, top right, from a wider screen up, where the browser can fill the screen. */
export function LabFullscreen() {
  const piece = useLabPiece();
  const { fullscreen, canFullscreen, toggleFullscreen } = useLabShell();
  if (canFullscreen === false) return null;
  return (
    <button
      ref={piece}
      type="button"
      onClick={toggleFullscreen}
      aria-label={fullscreen ? "Exit full screen" : "Full screen"}
      title={fullscreen ? "Exit full screen (Esc)" : "Full screen (F)"}
      className={cn(
        LAB_SURFACE,
        "absolute top-[1.375rem] right-4 z-20 hidden size-11 items-center justify-center rounded-lg text-foreground transition-colors outline-none hover:bg-[rgb(20_16_44/0.92)] focus-visible:ring-2 focus-visible:ring-ring md:flex",
      )}
    >
      {fullscreen ? <MinimizeIcon className="size-4.5" /> : <MaximizeIcon className="size-4.5" />}
    </button>
  );
}
