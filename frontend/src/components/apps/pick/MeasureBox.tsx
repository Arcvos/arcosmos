// Measuring from a picked star to another, on a map of them: what to click, then how far it is.
import { LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { roundToUncertainty } from "#/components/apps/format";
import type { DistanceBody } from "#/components/apps/neighborhood/types";
import { Sourced } from "#/components/apps/viewport/overlay";
import { PLAIN_BUTTON } from "#/components/apps/viewport/surface";
import { inLightYears } from "./starInfo";

/** A star measured to: one of the map's own, or the Sun. */
export interface MeasureTarget {
  /** Its key on the map. */
  key: string;
  name: string;
  /** Its Arcosmos object, which the API names it by; null for a row with none. */
  objectId: string | null;
}

/** A distance being measured from the picked star to another, by GET /objects/{a}/distance/{b}. */
export type Measurement =
  | { to: MeasureTarget; status: "pending" }
  | { to: MeasureTarget; status: "done"; body: DistanceBody }
  | { to: MeasureTarget; status: "error"; message: string };

/** Measuring from the picked star to the next one picked. */
export interface Measuring {
  on: boolean;
  measurement: Measurement | null;
  /** Which stars can be measured to: "Any star within 20 light-years of the Sun". */
  hint: string;
  /** Why the last star clicked can't be measured to, if it can't. */
  missed: string | null;
  /** Starts measuring, or starts again; or stops. */
  set: (on: boolean) => void;
}

export function MeasureBox({ from, measuring }: { from: string; measuring: Measuring }) {
  const { measurement, missed, hint, set } = measuring;
  const distance = measurement?.status === "done" ? measurement.body.data.distance : null;
  const ly = distance && inLightYears(distance);
  const pc = distance?.uncertainty
    ? roundToUncertainty(distance.value, distance.uncertainty.value)
    : null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-nebula/60 bg-nebula/15 p-3.5 md:p-4">
      <div className="flex flex-col gap-1.5" aria-live="polite">
        {measurement === null ? (
          <>
            <p className="text-base font-semibold">
              <span className="pointer-coarse:hidden">Click</span>
              <span className="hidden pointer-coarse:inline">Tap</span> another star
            </p>
            <p className="text-[13px] leading-snug text-muted-foreground">{missed ?? hint}</p>
          </>
        ) : (
          <p className="text-[13px] font-medium text-muted-foreground">
            {from} to {measurement.to.name}
          </p>
        )}
        {measurement?.status === "pending" && (
          <p className="flex h-7 items-center gap-2 text-sm">
            <LoaderCircleIcon className="size-4 animate-spin" />
            Measuring
          </p>
        )}
        {measurement?.status === "error" && (
          <p className="text-sm text-destructive">{measurement.message}</p>
        )}
        {distance && ly && (
          <>
            <p className="text-xl leading-tight font-semibold tabular-nums">
              {ly.value}
              {ly.error && ` ± ${ly.error}`} <span className="text-base">light-years</span>
            </p>
            <p className="text-[13px] leading-snug text-muted-foreground">
              <Sourced
                source={`Each star is placed at 1000 / parallax, and the uncertainty comes from both parallaxes' errors. As computed: ${distance.value}${distance.uncertainty ? ` ± ${distance.uncertainty.value}` : ""} pc.`}
              >
                {pc ? `${pc.value} ± ${pc.error}` : distance.value} parsecs, in a straight line
              </Sourced>
            </p>
          </>
        )}
      </div>
      <div className="flex gap-2">
        {measurement && (
          <button type="button" onClick={() => set(true)} className={cn(PLAIN_BUTTON, "flex-1")}>
            Another star
          </button>
        )}
        <button type="button" onClick={() => set(false)} className={cn(PLAIN_BUTTON, "flex-1")}>
          {measurement ? "Done" : "Cancel"}
        </button>
      </div>
    </div>
  );
}
