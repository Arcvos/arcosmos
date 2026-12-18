// Where an object's page leads: its size beside the Sun's or Earth's, its planets, the stars
// around it, and its place on the Gaia map. Each shows only for an object its app can take.
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, OrbitIcon, SparklesIcon, WaypointsIcon } from "lucide-react";
import { counted, inProse } from "#/components/apps/head-text";
import { isSun } from "#/components/apps/portrait/portrait";
import { EARTH_IN_SOLAR_RADII, planetRadius, starRadius } from "#/components/apps/sizes/radius";
import { BesideIcon, Tile, Tiles } from "#/components/apps/viewport/card";
import { canonicalPairKey, pairSide } from "#/lib/object-paths";
import type { ObjectData } from "./types";

/** What the links need to know of the object. */
interface Linked {
  object: ObjectData;
  whiteDwarf: boolean;
  /** Its key on its own page (lib/object-paths.ts), for links to its comparisons. */
  objectKey: string | null;
}

/** The bodies an object's size is compared with: their pages' keys and radii in R☉. */
const BESIDE = {
  Sun: { key: "sun", radius: 1 },
  Earth: { key: "earth", radius: EARTH_IN_SOLAR_RADII },
} as const;

/**
 * The size comparison beside the Sun or Earth, for a star or planet whose size is known. On
 * the object's own page it is the comparison's page by its canonical key (the smaller body
 * first), so a search engine reaches it directly; elsewhere, the app's query, which moves there.
 */
function besideLink({ object, whiteDwarf, objectKey }: Linked) {
  const sun = isSun(object);
  const planet = object.object_type === "planet";
  const radius = planet
    ? object.canonical_name !== "Earth"
      ? planetRadius(object)
      : null
    : !sun
      ? starRadius(object, { sun: false, whiteDwarf })
      : null;
  if (!radius) return null;
  const beside = planet ? "Earth" : "Sun";
  const other = BESIDE[beside];
  const link = objectKey
    ? ({
        to: "/compare/$pair",
        params: {
          pair: canonicalPairKey(
            [other.key, pairSide(objectKey, object.id)],
            [other.radius, radius.value],
          ),
        },
      } as const)
    : ({ to: "/apps/sizes", search: { a: beside, b: object.id } } as const);
  return { link, beside: inProse(beside) };
}

/** The comparison as a line of text, for under the page's summary. */
export function CompareLink(props: Linked) {
  const compare = besideLink(props);
  if (!compare) return null;
  return (
    <Link
      {...compare.link}
      className="inline-flex items-center gap-1 self-start text-sm font-medium text-nebula-soft underline-offset-3 hover:underline"
    >
      Compare {inProse(props.object.canonical_name)}'s size with {compare.beside}
      <ArrowRightIcon className="size-3.5" />
    </Link>
  );
}

/** The catalogs whose rows the neighborhood maps. */
const NEARBY = new Set(["cns5", "gcns"]);

/** The card's buttons for an object. */
export function ObjectActions(props: Linked) {
  const { object, objectKey } = props;
  const compare = besideLink(props);
  const planets = object.relations.filter((r) => r.relation === "orbited_by").length;
  const host = object.relations.some((r) => r.relation === "orbits");
  const star = object.object_type === "star" || object.object_type === "brown_dwarf";
  const nearby = object.sources.some((s) => NEARBY.has(s.catalog));
  const inGaia = star && object.identifiers.some((i) => i.namespace.startsWith("gaia_dr"));
  // The app's box shows what it's asked for: the name, where the name leads back here.
  const q = objectKey && objectKey !== object.id ? object.canonical_name : object.id;
  return (
    <Tiles label={`More about ${inProse(object.canonical_name)}`}>
      {compare && (
        <Tile kind="main" asChild>
          <Link {...compare.link}>
            <BesideIcon />
            Beside {compare.beside}
          </Link>
        </Tile>
      )}
      {(planets > 0 || host) && (
        <Tile asChild>
          <Link to="/apps/system" search={{ q: object.id }}>
            <OrbitIcon />
            {planets > 0 ? counted(planets, "planet") : "Its system"}
          </Link>
        </Tile>
      )}
      {nearby && (
        <Tile asChild>
          <Link to="/apps/neighborhood" search={{ q }} title="Map the stars around it">
            <WaypointsIcon />
            Nearby stars
          </Link>
        </Tile>
      )}
      {inGaia && (
        <Tile asChild>
          <Link to="/apps/gaia" search={{ q }} title="Fly to it among the stars Gaia measured">
            <SparklesIcon />
            Gaia map
          </Link>
        </Tile>
      )}
    </Tiles>
  );
}
