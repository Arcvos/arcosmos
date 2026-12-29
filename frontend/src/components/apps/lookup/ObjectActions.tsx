// Where an object's page leads: its size beside the Sun's or Earth's, its planets, the stars
// around it, and its place on the Milky Way map. Each shows only for an object its app can take.
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, OrbitIcon, SparklesIcon, WaypointsIcon } from "lucide-react";
import { cn } from "cn";
import { isOnMap } from "#/components/apps/gaia/onMap";
import { counted, inProse } from "#/components/apps/head-text";
import { isSun } from "#/components/apps/portrait/portrait";
import { EARTH_IN_SOLAR_RADII, planetRadius, starRadius } from "#/components/apps/sizes/radius";
import { BesideIcon, Tile, Tiles } from "#/components/apps/viewport/card";
import { useViewport } from "#/components/apps/viewport/Viewport";
import { canonicalPairKey, pairSide } from "#/lib/object-paths";
import { comparisonImageSrc } from "#/lib/share-images";
import { LINK } from "#/components/ui/looks";
import { NEAREST_STARS } from "./NearbyStars";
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
 * Crawlers are asked to follow it only to a well-known comparison, the ones robots.txt allows.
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
  const pair = objectKey
    ? canonicalPairKey([other.key, pairSide(objectKey, object.id)], [other.radius, radius.value])
    : null;
  const rel = pair && comparisonImageSrc(pair) ? undefined : "nofollow";
  const link = pair
    ? ({ to: "/compare/$pair", params: { pair }, rel } as const)
    : ({ to: "/apps/sizes", search: { a: beside, b: object.id }, rel } as const);
  return { link, beside: inProse(beside) };
}

/** The comparison as a line of text, for under the page's summary. */
export function CompareLink(props: Linked) {
  const compare = besideLink(props);
  if (!compare) return null;
  return (
    <Link
      {...compare.link}
      className={cn(LINK, "inline-flex items-center gap-1 self-start text-sm font-semibold")}
    >
      Compare {inProse(props.object.canonical_name)}'s size with {compare.beside}
      <ArrowRightIcon className="size-3.5" />
    </Link>
  );
}

/**
 * Scrolls to a section once the browser has left full screen. Chrome puts the page back where it
 * was scrolled to as it leaves, over the jump a link to the section made.
 */
function scrollAfterFullscreen(id: string) {
  const scroll = () => document.getElementById(id)?.scrollIntoView();
  document.addEventListener(
    "fullscreenchange",
    () => requestAnimationFrame(() => requestAnimationFrame(scroll)),
    { once: true },
  );
}

/** The card's buttons for an object. */
export function ObjectActions({
  nearbyStars,
  ...props
}: Linked & {
  /** Whether the page lists the stars nearest it. */
  nearbyStars: boolean;
}) {
  const { object, objectKey } = props;
  const { exitFullscreen } = useViewport();
  const compare = besideLink(props);
  const planets = object.relations.filter((r) => r.relation === "orbited_by").length;
  const host = object.relations.some((r) => r.relation === "orbits");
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
          <Link to="/apps/system" search={{ q: object.id }} rel="nofollow">
            <OrbitIcon />
            {planets > 0 ? counted(planets, "planet") : "Its system"}
          </Link>
        </Tile>
      )}
      {nearbyStars && (
        <Tile asChild>
          {/* Below the portrait, which fills the screen in full screen. */}
          <a
            href={`#${NEAREST_STARS}`}
            title="The stars nearest it, further down this page"
            onClick={() => {
              if (document.fullscreenElement) scrollAfterFullscreen(NEAREST_STARS);
              exitFullscreen();
            }}
          >
            <WaypointsIcon />
            Nearest stars
          </a>
        </Tile>
      )}
      {isOnMap(object) && (
        <Tile asChild>
          <Link
            to="/apps/milky-way"
            search={{ q }}
            rel="nofollow"
            title="Fly to it among the stars of our galaxy"
          >
            <SparklesIcon />
            Milky Way map
          </Link>
        </Tile>
      )}
    </Tiles>
  );
}
