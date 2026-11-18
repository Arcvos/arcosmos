// How the stellar neighborhood app prints the API's values: in full, never rounded, with
// the uncertainty the API gives.
import { cn } from "cn";

/** A value with a unit and a symmetric uncertainty, as the nearby routes give distances, parallaxes and magnitudes. */
export interface Quantity {
  value: number;
  unit: string;
  uncertainty: { value: number } | null;
}

/** A quantity in full: "1.3020392309 pc", with "± 0.0001" beneath it unless `inline`. */
export function QuantityValue({
  q,
  inline = false,
  className,
}: {
  q: Quantity | null | undefined;
  inline?: boolean;
  className?: string;
}) {
  if (!q) return <span className="text-muted-foreground/60">—</span>;
  const unit = q.unit === "mag" ? "" : ` ${q.unit}`;
  return (
    // Values are printed in full, up to 17 digits, so they may wrap anywhere in a narrow column.
    <span
      className={cn(
        "min-w-0 font-mono tabular-nums wrap-anywhere",
        inline ? "inline" : "flex flex-col",
        className,
      )}
    >
      <span>
        {q.value}
        {unit}
      </span>
      {q.uncertainty && (
        <span className="text-[11px] text-muted-foreground">
          {inline && " "}± {q.uncertainty.value}
        </span>
      )}
    </span>
  );
}
