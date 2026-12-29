// The stars nearest a star, on its page: the nearby-stars table's rows around it, by their
// distance from it rather than from the Sun, each with its planets. In the server's HTML, so a
// search for what's near a star finds it.
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { catalogInProse, lightYearsText, objectTypeLabel } from "#/components/apps/format";
import { counted, inProse, listInProse } from "#/components/apps/head-text";
import { starKey, starName } from "#/components/apps/nearby/stars";
import type { NearbyBody, NearbyStar } from "#/components/apps/nearby/types";
import { ObjectLink } from "#/components/apps/parts";
import { published } from "#/components/apps/pick/starInfo";
import { isSun } from "#/components/apps/portrait/portrait";
import { lightYearsAbout } from "#/components/lists/ListParts";
import { Card } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { LINK } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { listNearby } from "#/server/objects";
import { LoadMore, usePages } from "./LoadMore";
import type { ObjectData, Related } from "./types";

/** The section's id, which the card's button and other pages lead to. */
export const NEAREST_STARS = "nearest-stars";

/**
 * Whether the page has the section: for a star of the nearby-stars table. One the table turned
 * out not to hold, or beyond it, has none.
 */
export function hasNearbyStars(nearby: Related["nearby"]): nearby is NonNullable<typeof nearby> {
  return nearby !== null && !("error" in nearby && nearby.error.code === "outside_coverage");
}

/** The stars nearest an object, nearest first. Key it by the object: it keeps the rows loaded. */
export function NearbyStars({
  object,
  nearby,
}: {
  object: ObjectData;
  nearby: NonNullable<Related["nearby"]>;
}) {
  const name = inProse(object.canonical_name);
  return (
    <section
      id={NEAREST_STARS}
      aria-labelledby={`${NEAREST_STARS}-title`}
      className="flex scroll-mt-6 flex-col gap-4"
    >
      <h2 id={`${NEAREST_STARS}-title`} className="heading text-xl">
        The nearest stars to {name}
      </h2>
      {"error" in nearby ? (
        <Message tone="error" title="The stars around it couldn't be read">
          <p>{nearby.error.message}</p>
        </Message>
      ) : (
        <Stars object={object} name={name} first={nearby} />
      )}
    </section>
  );
}

function Stars({ object, name, first }: { object: ObjectData; name: string; first: NearbyBody }) {
  const pages = usePages(first, (cursor) => listNearby({ data: { id: object.id, cursor } }));
  const { rows } = pages;
  const sun = isSun(object);
  const { page, query, coverage } = first.metadata;
  const radius = `${query.radius.value} light-years`;
  const nearest = first.data[0];
  // The table they're rows of is Arcosmos's own, joined from the other catalogs.
  const { catalogs } = first.metadata;
  const credits = catalogs
    .filter((c) => c.id !== "nearby-stars")
    .map((c) => catalogInProse(c.id, catalogs));
  const estimated = rows.some((r) => !r.photometry.g_mag && r.photometry.g_mag_from_hip);

  return (
    <>
      <p className="max-w-[72ch] text-base leading-relaxed text-foreground/85">
        {nearest ? (
          <>
            The catalogs of nearby stars list{" "}
            {counted(page.total, "star or brown dwarf", "stars and brown dwarfs")} within {radius}{" "}
            of {name}. The nearest, {inProse(starName(nearest))}, is{" "}
            {lightYearsAbout(nearest.distance)} light-years from it.
          </>
        ) : (
          <>
            The catalogs of nearby stars list no star within {radius} of {name}.
          </>
        )}
        {!coverage.sphere_inside_volume && (
          <>
            {" "}
            They reach about{" "}
            {lightYearsAbout({
              value: coverage.volume_radius_pc,
              unit: "pc",
            })}{" "}
            light-years from the Sun, so some stars near {name} may be missing.
          </>
        )}
        {sun && (
          <>
            {" "}
            There is also a list of{" "}
            <Link to="/nearest-stars" className={LINK}>
              the 100 nearest stars
            </Link>
            .
          </>
        )}
      </p>
      {rows.length > 0 && (
        <>
          <Card flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Star</TableHead>
                  <TableHead numeric>{sun ? "Distance (ly)" : "From it (ly)"}</TableHead>
                  {!sun && <TableHead numeric>From the Sun (ly)</TableHead>}
                  <TableHead numeric>G (mag)</TableHead>
                  <TableHead numeric>Planets</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((star) => (
                  <StarRow key={starKey(star)} star={star} fromSun={!sun} />
                ))}
              </TableBody>
            </Table>
          </Card>
          <LoadMore pages={pages} noun="stars" />
          <p className={cn(FINE_PRINT, "max-w-3xl")}>
            From {listInProse(credits)}. Each distance is worked out from the stars' parallaxes and
            rounded to its uncertainty.
            {estimated &&
              " † G estimated from Hipparcos's measurements, for a star too bright for Gaia's own."}
          </p>
        </>
      )}
    </>
  );
}

/**
 * The Sun's row, and its planets: the API counts only the NASA Exoplanet Archive's, so none of
 * the Sun's.
 */
const SUN = { key: "cns5:0", planets: 8 };

const NONE = <span className="text-muted-foreground">—</span>;

// Its links are nofollow: the sitemap and the star lists lead crawlers to the well-known stars.
function StarRow({ star, fromSun }: { star: NearbyStar; fromSun: boolean }) {
  const { object, photometry } = star;
  const g = photometry.g_mag ?? photometry.g_mag_from_hip;
  const sun = starKey(star) === SUN.key;
  const planets = sun ? SUN.planets : star.planet_count;
  return (
    <TableRow>
      <TableCell>
        <div className="flex flex-col">
          {object ? <ObjectLink object={object} nofollow /> : <span>{starName(star)}</span>}
          <span className="text-xs text-muted-foreground">
            {objectTypeLabel(object?.object_type ?? null)}
          </span>
        </div>
      </TableCell>
      <TableCell numeric>{lightYearsText(star.distance)}</TableCell>
      {fromSun && (
        <TableCell numeric className="text-muted-foreground">
          {sun ? "—" : lightYearsText(star.distance_from_sun)}
        </TableCell>
      )}
      <TableCell numeric>
        {g ? (
          <span title={`As published: ${g.value}`}>
            {published("G", g, "")[0].value}
            {!photometry.g_mag && "†"}
          </span>
        ) : (
          NONE
        )}
      </TableCell>
      <TableCell numeric>
        {planets > 0 && object ? (
          <ObjectLink object={object} to="/apps/system" nofollow>
            {planets}
          </ObjectLink>
        ) : (
          NONE
        )}
      </TableCell>
    </TableRow>
  );
}
