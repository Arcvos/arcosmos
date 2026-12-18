import type { CatalogInfo } from "api/rpc";
import { formatDec, formatRa } from "#/components/apps/format";
import { ObjectLink, SourceLabel, TypeBadge } from "#/components/apps/parts";
import { Facts, FINE_PRINT } from "#/components/apps/viewport/overlay";
import type { NearbyCenter } from "./types";
import { QuantityValue } from "./values";

/** The map's center, under it: what the API places it by, in full. */
export function CenterDetails({
  center,
  catalogs,
}: {
  center: NearbyCenter;
  catalogs: CatalogInfo[];
}) {
  const { position } = center;
  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="flex flex-col gap-1.5">
        <span className={FINE_PRINT}>The map's center</span>
        <h3 className="font-display text-xl leading-tight font-black font-stretch-125%">
          <ObjectLink object={center.object} />
        </h3>
        <TypeBadge type={center.object.object_type} className="self-start" />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Facts
          columns={4}
          facts={[
            {
              label: "Distance from the Sun",
              value: <QuantityValue q={center.distance_from_sun} />,
            },
            {
              label: "Position (ICRS)",
              value: position
                ? `${formatRa(position.ra)} ${formatDec(position.dec)}`
                : "The origin: it's the Sun",
              extra: position && (
                <>
                  {position.ra}°, {position.dec}°
                  {position.epoch !== null && ` · J${position.epoch}`}
                </>
              ),
              wide: true,
            },
            { label: "From", value: <SourceLabel source={center.source} catalogs={catalogs} /> },
          ]}
        />
        <p className="max-w-[68ch] text-sm text-muted-foreground">
          Pick a star on the map or in the table to see its values, center the map on it, or measure
          the distance to another star.
        </p>
      </div>
    </div>
  );
}
