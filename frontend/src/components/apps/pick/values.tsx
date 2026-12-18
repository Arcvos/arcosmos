// How a pick's card prints the API's values, and names what they come from.
import type { CatalogInfo, Source } from "api/rpc";
import { objectTypeLabel, roundToUncertainty } from "#/components/apps/format";
import { QuantityValue, type Quantity } from "#/components/apps/neighborhood/values";
import { SourceLabel } from "#/components/apps/parts";
import type { FullValue } from "#/components/apps/viewport/card";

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
