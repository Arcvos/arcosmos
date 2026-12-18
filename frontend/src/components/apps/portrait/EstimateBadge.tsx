// Marks a type as Arcosmos's estimate, wherever one shows, and says on hover what it's from.
import { Sourced } from "#/components/apps/viewport/overlay";
import type { Estimate } from "./estimate";

export function EstimateBadge({ estimate }: { estimate: Estimate }) {
  return (
    <Sourced source={estimate.source}>
      <span className="inline-block rounded-full border border-white/25 px-2 text-xs leading-5 font-semibold text-foreground">
        Estimate
      </span>
    </Sourced>
  );
}
