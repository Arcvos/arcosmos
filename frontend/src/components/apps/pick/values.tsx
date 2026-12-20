// How a pick's card prints the API's values, in full, with the uncertainty the API gives, and
// names what they come from.
import type { CatalogInfo, Source } from "api/rpc";
import { cn } from "cn";
import { objectTypeLabel, roundToUncertainty } from "#/components/apps/format";
import { SourceLabel } from "#/components/apps/parts";
import type { FullValue } from "#/components/apps/viewport/card";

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
  if (!q) return <span className="text-muted-foreground">—</span>;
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
        <span className="text-2xs text-muted-foreground">
          {inline && " "}± {q.uncertainty.value}
        </span>
      )}
    </span>
  );
}

/** An object's type in words, as a title's start: "Star", "Brown dwarf". */
export function kindOf(type: string | null) {
  const label = objectTypeLabel(type);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * A value the API estimates or derives, rounded to its uncertainty, since its further digits
 * mean nothing; the value as computed shows on hover.
 */
export function DerivedValue({ q }: { q: Quantity | null | undefined }) {
  const rounded = q?.uncertainty ? roundToUncertainty(q.value, q.uncertainty.value) : null;
  if (!q || !rounded) return <QuantityValue q={q} />;
  const unit = q.unit === "mag" ? "" : ` ${q.unit}`;
  return (
    <span
      className="flex min-w-0 flex-col font-mono tabular-nums"
      title={`As computed: ${q.value} ± ${q.uncertainty?.value}${unit}`}
    >
      <span>
        {rounded.value}
        {unit}
      </span>
      <span className="text-muted-foreground">± {rounded.error}</span>
    </span>
  );
}

/** The catalog and release a star's row is from, among all values. */
export function catalogValue(source: Source, catalogs: CatalogInfo[]): FullValue {
  return { label: "Catalog", value: <SourceLabel source={source} catalogs={catalogs} /> };
}
