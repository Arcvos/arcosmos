import { CircleAlertIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { GLASS } from "#/components/ui/looks";
import { Stage } from "./Viewport";

/**
 * Over an empty drawing while its data loads, so it doesn't look stuck: a spinner and what's
 * loading, or why it didn't. The server's page has it too, so it shows from the first paint,
 * centered in the space the interface leaves.
 */
export function StageStatus({
  loading,
  detail,
  error,
}: {
  /** What is loading: "Loading the stars". */
  loading: string;
  /** How far it has got, under that. */
  detail?: string;
  /** Why it didn't load, as a sentence, in place of the rest. */
  error: string | null;
}) {
  return (
    <Stage className="pointer-events-none flex items-center justify-center p-6">
      <div
        role="status"
        className={cn(GLASS, "flex max-w-xs items-center gap-3 rounded-xl px-4 py-3.5 text-sm")}
      >
        {error ? (
          <>
            <CircleAlertIcon className="size-5 shrink-0 text-destructive" />
            <span className="leading-snug">{error}</span>
          </>
        ) : (
          <>
            <LoaderCircleIcon className="size-5 shrink-0 animate-spin text-nebula-soft" />
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">{loading}</span>
              {/* Its count runs up several times a second: read out, it would talk over all else. */}
              {detail && (
                <span aria-hidden="true" className="text-xs text-muted-foreground">
                  {detail}
                </span>
              )}
            </span>
          </>
        )}
      </div>
    </Stage>
  );
}
