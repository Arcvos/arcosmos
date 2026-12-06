import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import type { CatalogInfo } from "api/rpc";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { CatalogCard, PanelHeading, TypeBadge } from "#/components/apps/parts";
import type { Example } from "#/components/apps/SearchForm";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
  BRIGHT_QUERY,
  gaiaRecord,
  LOCATE_QUERY,
  locateStar,
  measureDistance,
  objectByDesignation,
  starsAround,
} from "#/server/gaia";
import { AppPage, PageBody, Viewport } from "#/components/apps/viewport/Viewport";
import type { Fact } from "#/components/apps/viewport/overlay";
import {
  ViewportPanel,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { brightMapStars, brightSightlines, placeBright, type Luminary } from "./bright";
import { FIELD_BASE, type FieldHidden, type FieldState, type FieldStatus } from "./field/loader";
import type { FieldSample, GaiaRelease } from "./field/octree";
import { fieldMapStar, type FieldPick } from "./field/pick";
import { placeInField } from "./field/place";
import { FieldRequestLog } from "./field/requests";
import { fieldStatusStore, type FieldStatusStore } from "./field/status";
import { FieldRequestCount, FieldRequestsView } from "./FieldRequests";
import {
  designationOf,
  fieldFacts,
  fieldNote,
  FieldStarDetails,
  fieldTitle,
  type FieldSelection,
} from "./FieldStarDetails";
import { sphereQuery } from "./explore";
import { ownLandmarks } from "./landmarks";
import type { Scene } from "./map";
import { StarMap, type FieldLocator } from "./StarMap";
import {
  brightFacts,
  BrightStarDetails,
  CenterDetails,
  StarDetails,
  type Measurement,
} from "./StarDetails";
import { StarTable } from "./StarTable";
import { useExploration, type ExploreStatus } from "./useExploration";
import {
  centerKey,
  centerPosition,
  heliocentric,
  LY_PER_PC,
  starKey,
  starColor,
  starName,
  starSize,
  toMapStars,
  type MapStar,
  type Rgb,
  type Vec3,
} from "./stars";
import type { GaiaResult, NearbyBody, NearbyCenter, NearbyStar, ObjectBody } from "./types";
import { QuantityValue } from "./values";

/** The sphere asked for a searched star's own row, pc: only it lies so near its place. */
const ROW_RADIUS_PC = 0.001;
/**
 * Around a searched star drawn as one of the map's own, pc: the nodes whose stars the field
 * checks for its Gaia id, to leave it out. Its catalog's distance and Gaia's can differ.
 */
const FOUND_HIDE_PC = 1;

/** A searched star the map doesn't draw yet: named on the map only, white. */
const CENTER_COLOR: Rgb = [240, 244, 255];

/**
 * The Sun as a star of the map, at the origin, drawn as every other star is. No catalog the
 * API reads gives it a G or a color, so it's drawn by Casagrande & VandenBerg (2018)'s: absolute
 * G 4.67, BP − RP 0.82. A picture: picking it shows the origin, as nothing picked does.
 */
function sunStar(center: NearbyCenter): MapStar {
  const absG = 4.67;
  const bpRp = 0.82;
  return {
    key: centerKey(center),
    position: [0, 0, 0],
    color: starColor(bpRp),
    size: starSize(absG),
    hollow: false,
    host: false,
    uncertain: false,
    label: center.object.canonical_name,
    named: true,
    popular: false,
    point: { absG, bpRp },
  };
}

/**
 * What's picked, and shown in the panel: one of the map's own stars (the nearby-stars
 * catalogs'), one of the sky's brightest (from Hipparcos, bright.ts), a Gaia field star, or a
 * star searched for that the map doesn't draw as its own.
 */
type Selection =
  | { kind: "star"; key: string }
  | { kind: "bright"; key: string }
  | FieldSelection
  | { kind: "found"; key: string; center: NearbyCenter };

function mergeCatalogs(lists: CatalogInfo[][]) {
  const byId = new Map<string, CatalogInfo>();
  for (const list of lists) for (const c of list) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** A query string for the nearby route, as the server function sent it. */
export function nearbyQuery(query: GaiaResult["query"], cursor?: string) {
  const params = new URLSearchParams({ radius: query.radius, limit: query.limit });
  if ("has_planets" in query && query.has_planets) params.set("has_planets", query.has_planets);
  if (cursor) params.set("cursor", cursor);
  return params.toString().replaceAll("+", "%20");
}

function Legend({ radius, sample }: { radius: string; sample: FieldSample | null }) {
  const item = "flex items-center gap-2.5";
  return (
    <section className="flex flex-col gap-3 text-xs leading-relaxed text-muted-foreground">
      <PanelHeading>Reading the map</PanelHeading>
      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        <li className={item}>
          <span className="size-1 shrink-0 rounded-full bg-[#fff1df] shadow-[0_0_3px_1px_rgb(255_210_160/0.7)]" />
          A star, as bright as it would look from where the camera is
        </li>
        <li className={item}>
          <span className="size-3 shrink-0 rounded-full border-[1.5px] border-white/70" />
          The star under the cursor, ringed and named. Click it to see it in the panel
        </li>
      </ul>
      <p className="max-w-[80ch]">
        The Sun is the origin, and up is galactic north. Each star sits at its published position,
        with no proper motion applied,{" "}
        {sample?.modelDistances
          ? `at 1000 / its parallax less ESA's zero-point where that is at least ${sample.minParallaxOverError ?? 5} times its error, else at GSP-Phot's model distance, an estimate from its spectrum, parallax and photometry. Model distances lean on a prior, and a picked star says which it has.`
          : "at 1000 / parallax."}{" "}
        Each is a point of light whose brightness follows its apparent magnitude from the camera.
        Colors are the blackbody color of a main-sequence star with that BP − RP, with no correction
        for dust: a picture, not a measurement.
      </p>
      <p className="max-w-[80ch]">
        Gaia&rsquo;s stars stream in as the camera moves, the brightest as seen from it first, up to
        about two million at once, and fade in and out rather than appear. Within {radius} of the
        Sun the stars come from the API&rsquo;s nearby-stars catalogs instead, drawn the same way,
        which add names and planets. The sky&rsquo;s brightest stars, to Hipparcos magnitude 3, come
        from Hipparcos wherever they are: Gaia lacks nearly all those brighter than Hp 2 and many of
        the rest. Each is drawn at 1000 / Hipparcos&rsquo;s parallax, by the G and BP − RP the API
        estimates Gaia would have measured from Hipparcos&rsquo;s photometry. Gaia&rsquo;s own
        copies of all these are left out, so none is drawn twice. The Sun, in no catalog, is drawn
        by Casagrande &amp; VandenBerg (2018)&rsquo;s absolute G and color.
      </p>
      <p className="max-w-[80ch]">
        Behind the stars is the real sky, in the direction each part of it lies:{" "}
        <a
          href="https://sci.esa.int/web/gaia/-/the-colour-of-the-sky-from-gaia-s-early-data-release-3-equirectangular-projection"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Gaia&rsquo;s map of the sky
        </a>{" "}
        (ESA/Gaia/DPAC,{" "}
        <a
          href="https://creativecommons.org/licenses/by-sa/3.0/igo/"
          className="underline underline-offset-2 hover:text-foreground"
        >
          CC BY-SA 3.0 IGO
        </a>
        ; acknowledgement A. Moitinho). Zoomed out, the Milky Way is a model, since no picture of it
        from outside exists. The Sun is 8.15 kpc from its center and 20.8 pc above its plane. The
        spiral arms are Reid et al. (2019)&rsquo;s fits to maser parallaxes, continued fainter where
        their data ends. The bar and disk follow Bland-Hawthorn &amp; Gerhard (2016). Only the stars
        are measured positions.
      </p>
    </section>
  );
}

/** A Gaia DR3 source_id as the API gives it (a string of digits), or null. */
function gaiaId(value: string | null | undefined): bigint | null {
  return value && /^\d+$/.test(value) ? BigInt(value) : null;
}

/** Each Gaia release's namespace among an object's identifiers, and its catalog's id. */
const RELEASES: Record<GaiaRelease, { namespace: string; catalog: "gaia-dr3" | "gaia-dr4" }> = {
  "Gaia DR3": { namespace: "gaia_dr3", catalog: "gaia-dr3" },
  "Gaia DR4": { namespace: "gaia_dr4", catalog: "gaia-dr4" },
};

/** An object's sources in a Gaia release, from its designations (`Gaia DR4 <source_id>`). */
function sourcesIn(object: ObjectBody["data"], release: GaiaRelease): bigint[] {
  const ids = object.identifiers.flatMap((i) => {
    const prefix = `${release} `;
    if (i.namespace !== RELEASES[release].namespace || !i.identifier.startsWith(prefix)) return [];
    const id = gaiaId(i.identifier.slice(prefix.length));
    return id === null ? [] : [id];
  });
  return [...new Set(ids)];
}

/**
 * An object's star among the Gaia field's: for each of its sources in the octree's release
 * (sourcesIn), that source's record (GET /catalogs/{id}/records/{source_id}), where the
 * octree placed it (field/place.ts), and the field star there (FieldLoader.find), until one
 * is found. Else why none was, as a sentence naming the object `name`. Each call made joins
 * `calls`; null once `live` says the answer is no longer wanted.
 */
async function sourceInField(
  name: string,
  sources: readonly bigint[],
  sample: FieldSample,
  locator: RefObject<FieldLocator | null>,
  calls: ApiCall[],
  live: () => boolean,
): Promise<{ pick: FieldPick; catalogs: CatalogInfo[] } | { why: string } | null> {
  const { release } = sample;
  const { catalog } = RELEASES[release];
  let why = "";
  for (const sourceId of sources) {
    const { body: record } = await gaiaRecord({ data: { catalog, sourceId: String(sourceId) } });
    if (!live()) return null;
    calls.push({
      label: `${release} ${sourceId}`,
      path: `/catalogs/${catalog}/records/${sourceId}`,
      body: record,
    });
    if ("error" in record) {
      why = record.error.message;
      continue;
    }
    const place = placeInField(record.data.columns, sample);
    if (!place.placed) {
      why = `The map can't draw ${name}: ${place.reason}.`;
      continue;
    }
    const pick = await locator.current?.find(sourceId, place.position, place.absG);
    if (!live()) return null;
    if (!pick) {
      why = `${name} should be among the map's ${release} stars, ${Math.round(place.distancePc).toLocaleString("en-US")} pc from the Sun, but the octree doesn't hold ${release} ${sourceId} there.`;
      continue;
    }
    return { pick, catalogs: record.metadata.catalogs };
  }
  return { why };
}

/**
 * The Gaia field's counts (field/loader.ts), each read from the status itself
 * (field/status.ts), so their updates re-render them, not the app.
 */
function FieldCount({ status, of }: { status: FieldStatusStore; of: "total" | "drawn" }) {
  const current = useSyncExternalStore(status.subscribe, status.get, () => null);
  if (!current || current.state !== "ready") return <>Loading…</>;
  return <>{current[of].toLocaleString("en-US")}</>;
}

/**
 * The map's keys and gestures, for the inspector's ? popover: a touch screen's gestures where
 * the main pointer is a finger. The popover renders only once opened, in the browser.
 */
function mapHelp(): HelpItem[] {
  const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  if (touch) {
    return [
      { keys: "Drag", does: "Move across the galactic plane: flick to glide" },
      { keys: "Pinch", does: "Zoom" },
      { keys: "Twist two fingers", does: "Turn" },
      { keys: "Two fingers up or down", does: "Tilt" },
      { keys: "Tap", does: "Pick a star" },
      { keys: "Double-tap", does: "Fly to a star, or zoom in on empty space" },
      { keys: "Two-finger tap", does: "Zoom out" },
    ];
  }
  return [
    { keys: "Drag", does: "Turn" },
    { keys: "Shift + drag", does: "Move across the galactic plane" },
    { keys: "Scroll", does: "Zoom" },
    { keys: "W A S D", does: "Move along the galactic plane, Shift for faster" },
    { keys: "Q E", does: "Down and up (or right-drag)" },
    { keys: "Arrow keys", does: "Turn" },
    { keys: "Click", does: "Pick a star" },
    {
      keys: "Double-click",
      does: "Fly to a star (or Enter on the picked one), or zoom in on empty space",
    },
    { keys: "H", does: "Hide the interface: tap, H or Esc brings it back" },
    { keys: "M", does: "Play a movie of the stars: any key or click stops it" },
  ];
}

/** Short notes on the stars loaded around where the camera settles (useExploration.ts). */
function explorationNotices(status: ExploreStatus, extra: number): Notice[] {
  if (status === "beyond") {
    return [
      {
        tone: "info",
        text: "No stars to load around here: the nearby-stars catalog reaches about 100 pc (326 ly) from the Sun.",
      },
    ];
  }
  if (status === "loading") return [{ tone: "info", text: "Loading the stars around the view." }];
  if (extra > 0) {
    return [
      {
        tone: "info",
        text: `Also drawing ${extra.toLocaleString("en-US")} stars loaded around where you've flown. The table lists the Sun's neighbors.`,
      },
    ];
  }
  return [];
}

/** A searched star the map doesn't draw as its own, for its name on the map (map.ts, extra). */
function foundMapStar(star: NearbyCenter, origin: NearbyCenter): MapStar {
  const p = centerPosition(star);
  const o = centerPosition(origin);
  return {
    key: centerKey(star),
    position: [p[0] - o[0], p[1] - o[1], p[2] - o[2]],
    color: CENTER_COLOR,
    size: 3,
    hollow: false,
    host: false,
    uncertain: false,
    label: star.object.canonical_name,
    named: true,
    popular: false,
  };
}

/**
 * The map, always around the Sun: the Gaia field, the nearby-stars catalogs' stars within a
 * fixed radius, and the picked star in the panel. Then the picked star's card, the legend,
 * the table and the catalogs.
 */
export function GaiaView({
  q,
  result,
  first,
  pending,
  examples,
}: {
  /** A star to fly to, from the URL. */
  q: string | undefined;
  result: GaiaResult;
  first: NearbyBody;
  pending: boolean;
  examples?: Example[];
}) {
  const { origin, query } = result;
  const { center, query: echo } = first.metadata;
  const radius = query.radius;
  const stars = first.data;

  // The Sun as the map places it: the origin.
  const centerFromSun = useMemo(() => centerPosition(center), [center]);
  const sun = useMemo(() => centerFromSun.map((v) => -v) as Vec3, [centerFromSun]);
  const ownKeys = useMemo(
    () => new Set([...stars.map(starKey), centerKey(center)]),
    [stars, center],
  );

  // The sky's brightest stars, from Hipparcos (bright.ts): drawn wherever they are, Gaia's
  // copies of them left out of the field along their sightlines.
  const { bright } = result;
  const luminaries = useMemo(
    () => ("error" in bright ? [] : bright.data.map(placeBright)),
    [bright],
  );
  const brightByKey = useMemo(() => new Map(luminaries.map((l) => [l.key, l])), [luminaries]);
  const brightByObject = useMemo(
    () =>
      new Map(luminaries.flatMap((l) => (l.star.object ? [[l.star.object.id, l] as const] : []))),
    [luminaries],
  );
  const brightByHip = useMemo(() => new Map(luminaries.map((l) => [l.star.hip, l])), [luminaries]);
  /**
   * The bright star an object is: the row linked to it, else the row of a HIP number it lists.
   * A HIP number that names several objects links its row to none of them: HIP 65378 names
   * Mizar and Mizar A.
   */
  const brightOf = (object: ObjectBody["data"]) =>
    brightByObject.get(object.id) ??
    object.identifiers
      .map((i) => (i.namespace === "hip" ? /^HIP (\d+)$/.exec(i.identifier) : null))
      .map((m) => (m ? brightByHip.get(Number(m[1])) : undefined))
      .find((l) => l !== undefined);
  const sightlines = useMemo(() => brightSightlines(luminaries), [luminaries]);

  // The Gaia field (field/): every star of the octree, drawn around the map's own, which it
  // leaves out by Gaia DR3 id (a DR4 octree gives each star's DR3 counterpart), and the
  // brightest stars along their sightlines. Its state is the app's; its counts and requests
  // only what shows them (field/status.ts, field/requests.ts).
  const [fieldStatus] = useState(fieldStatusStore);
  const [fieldLog] = useState(() => new FieldRequestLog());
  const [fieldState, setFieldState] = useState<FieldState | null>(null);
  const [sample, setSample] = useState<FieldSample | null>(null);
  const onFieldStatus = useCallback(
    (status: FieldStatus) => {
      fieldStatus.set(status);
      setFieldState(status.state);
      if (status.sample) setSample(status.sample);
    },
    [fieldStatus],
  );
  const fieldReady = fieldState === "ready";
  // Stars searched for beyond the map's own, each drawn once its row loads (find).
  const [foundStars, setFoundStars] = useState<NearbyStar[]>([]);
  // The map's own stars, by Gaia DR3 id, within its sphere, and each found star, at its place.
  const fieldHidden = useMemo<FieldHidden>(() => {
    const ids = new Set<bigint>();
    const spheres = [{ center: centerFromSun, radius: echo.radius.pc }];
    for (const s of stars) {
      const id = gaiaId(s.designations.gaia_dr3);
      if (id !== null) ids.add(id);
    }
    for (const s of foundStars) {
      const id = gaiaId(s.designations.gaia_dr3);
      if (id === null) continue;
      ids.add(id);
      // Wide enough for the field's own place for it, from Gaia's parallax.
      const place = heliocentric(s.position, s.distance_from_sun.value);
      spheres.push({ center: place, radius: FOUND_HIDE_PC });
    }
    return { spheres, ids, sightlines };
  }, [stars, foundStars, centerFromSun, echo.radius.pc, sightlines]);
  const field = useMemo(
    () => ({ base: FIELD_BASE, hidden: fieldHidden, log: fieldLog }),
    [fieldHidden, fieldLog],
  );

  // Without the field (no WebGL2, or the octree can't be reached), the map loads the
  // nearby-stars catalogs' stars around wherever the camera settles, as the stellar
  // neighborhood does.
  const exploration = useExploration({
    resetKey: result,
    sun,
    radiusPc: echo.radius.pc,
    planets: false,
    searchedKeys: ownKeys,
  });
  const mapped = useMemo(() => {
    const more = [...foundStars, ...exploration.explored];
    if (more.length === 0) return stars;
    const seen = new Set(ownKeys);
    const added = more.filter((s) => {
      const key = starKey(s);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return [...stars, ...added];
  }, [stars, foundStars, exploration.explored, ownKeys]);
  const byKey = useMemo(() => new Map(mapped.map((s) => [starKey(s), s])), [mapped]);
  const mapStars = useMemo(() => toMapStars(mapped, center), [mapped, center]);

  const [movie, setMovie] = useState(false);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [distanceCall, setDistanceCall] = useState<ApiCall | null>(null);
  const [lookupCall, setLookupCall] = useState<ApiCall | null>(null);
  const [extraCatalogs, setExtraCatalogs] = useState<CatalogInfo[]>([]);
  const measureRun = useRef(0);
  const lookupRun = useRef(0);
  const mapRef = useRef<HTMLDivElement>(null);

  // A star searched in the box, or named in the URL: the map flies to it and picks it.
  const [goTo, setGoTo] = useState<{ position: Vec3; n: number } | null>(null);
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{
    /**
     * The calls the search made: where the nearby-stars catalogs place it, and then its own
     * row when the map didn't draw it, or, beyond them, its object and Gaia record.
     */
    calls: ApiCall[];
    notice: Notice | null;
  } | null>(null);
  const findRun = useRef(0);
  /** Finds a searched star among the Gaia field's (StarMap). */
  const locator = useRef<FieldLocator | null>(null);

  // A searched star the map didn't draw has loaded around where the camera settled: it's
  // one of the map's own now. So has a bright star's row in the nearby-stars table, which the
  // map then draws in its place.
  if (selected?.kind === "found" && byKey.has(selected.key)) {
    setSelected({ kind: "star", key: selected.key });
  }
  const brightRow = selected?.kind === "bright" ? brightByKey.get(selected.key)?.nearbyKey : null;
  if (brightRow && byKey.has(brightRow)) setSelected({ kind: "star", key: brightRow });

  const picked = selected?.kind === "star" ? (byKey.get(selected.key) ?? null) : null;
  const pickedBright: Luminary | null =
    selected?.kind === "bright" ? (brightByKey.get(selected.key) ?? null) : null;

  async function measure(from: NearbyStar, to: NearbyStar) {
    const run = ++measureRun.current;
    if (!from.object || !to.object) {
      setMeasurement({
        to,
        status: "error",
        message: `${starName(to)} has no Arcosmos object, so the API can't name it to measure to.`,
      });
      return;
    }
    setMeasurement({ to, status: "pending" });
    try {
      const { body } = await measureDistance({ data: { from: from.object.id, to: to.object.id } });
      if (run !== measureRun.current) return;
      setDistanceCall({
        label: "Distance",
        path: `/objects/${from.object.id}/distance/${to.object.id}`,
        body,
      });
      if ("error" in body) {
        setMeasurement({ to, status: "error", message: body.error.message });
      } else {
        setMeasurement({ to, status: "done", body });
        setExtraCatalogs((prev) => mergeCatalogs([prev, body.metadata.catalogs]));
      }
    } catch (error) {
      console.error(error);
      if (run === measureRun.current) {
        setMeasurement({
          to,
          status: "error",
          message: "The app couldn't reach the Arcosmos API.",
        });
      }
    }
  }

  /**
   * Picks a Gaia field star: shown at once from its record, then named by its Gaia id (the
   * octree's release) as its node's ids load, then by what the API knows of that designation,
   * unless a search has asked already (`known`).
   */
  async function pickField(pick: FieldPick, known?: ObjectBody) {
    const run = ++lookupRun.current;
    const key = pick.star.key;
    setSelected({
      kind: "field",
      key,
      star: pick.star,
      release: pick.release,
      sourceId: null,
      idError: null,
      lookup: null,
    });
    const update = (change: (s: FieldSelection) => FieldSelection) =>
      setSelected((s) => (s?.kind === "field" && s.key === key ? change(s) : s));
    let id: bigint;
    try {
      id = await pick.sourceId;
    } catch (error) {
      if (run === lookupRun.current) {
        update((s) => ({ ...s, idError: error instanceof Error ? error.message : String(error) }));
      }
      return;
    }
    if (run !== lookupRun.current) return;
    if (known) {
      update((s) => ({ ...s, sourceId: id, lookup: { status: "found", body: known } }));
      return;
    }
    update((s) => ({ ...s, sourceId: id, lookup: { status: "pending" } }));
    const designation = designationOf(pick.release, id);
    try {
      const { body } = await objectByDesignation({ data: { designation } });
      if (run !== lookupRun.current) return;
      setLookupCall({ label: "Picked star", path: `/objects/${pathSegment(designation)}`, body });
      if ("error" in body) {
        const lookup =
          body.error.code === "not_found"
            ? ({ status: "none" } as const)
            : ({ status: "error", message: body.error.message } as const);
        update((s) => ({ ...s, lookup }));
      } else {
        update((s) => ({ ...s, lookup: { status: "found", body } }));
        setExtraCatalogs((prev) => mergeCatalogs([prev, body.metadata.catalogs]));
      }
    } catch (error) {
      console.error(error);
      if (run === lookupRun.current) {
        update((s) => ({
          ...s,
          lookup: { status: "error", message: "The app couldn't reach the Arcosmos API." },
        }));
      }
    }
  }

  function pick(key: string | null, fieldPick: FieldPick | null, from: "map" | "table") {
    setFound((f) => f && { ...f, notice: null });
    const own = key ? byKey.get(key) : undefined;
    if (measuring && picked && own && key !== selected?.key) {
      void measure(picked, own);
      return;
    }
    if (measuring && !key) return; // a click on empty space doesn't end a measurement
    setMeasuring(false);
    setMeasurement(null);
    if (fieldPick) {
      void pickField(fieldPick);
      return;
    }
    lookupRun.current++;
    if (key && brightByKey.has(key)) {
      setSelected({ kind: "bright", key });
      return;
    }
    setSelected(own && key ? { kind: "star", key } : null);
    if (from === "table") mapRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  /**
   * Flies to a star searched in the box or named in the URL, and picks it: one of the
   * nearby-stars catalogs' (within about 100 pc), else one of the Gaia field's (findInField).
   */
  async function find(query: string) {
    const run = ++findRun.current;
    setFinding(true);
    try {
      const { body } = await locateStar({ data: { q: query } });
      if (run !== findRun.current) return;
      const params = new URLSearchParams(LOCATE_QUERY).toString().replaceAll("+", "%20");
      const call: ApiCall = {
        label: `Find ${query}`,
        path: `/objects/${pathSegment(query)}/nearby?${params}`,
        body,
      };
      if ("error" in body) {
        const notice: Notice = { tone: "error", text: body.error.message };
        if (body.error.code === "outside_coverage") {
          await findInField(query, run, call, notice);
          return;
        }
        setFound({ calls: [call], notice });
        return;
      }
      const { center: star, target: asked } = body.metadata;
      const there = centerPosition(star);
      const position: Vec3 = [
        there[0] - centerFromSun[0],
        there[1] - centerFromSun[1],
        there[2] - centerFromSun[2],
      ];
      setGoTo((g) => ({ position, n: (g?.n ?? 0) + 1 }));
      measureRun.current++;
      lookupRun.current++;
      setMeasuring(false);
      setMeasurement(null);
      const key = centerKey(star);
      const notice: Notice | null =
        star.via === "host_star"
          ? {
              tone: "info",
              text: `${asked.canonical_name} is a planet, so the map flies to the star it orbits, ${star.object.canonical_name}.`,
            }
          : null;
      setFound({ calls: [call], notice });
      if (star.object.id === center.object.id) {
        setSelected(null);
        return;
      }
      if (byKey.has(key)) {
        setSelected({ kind: "star", key });
        return;
      }
      // Beyond the map's own stars: shown at once from what the search gave, then drawn as
      // one of them once its row loads, so a star Gaia lacks (Vega) is drawn too.
      setSelected({ kind: "found", key, center: star });
      const point = sphereQuery({ center: position, radius: ROW_RADIUS_PC }, sun);
      const around = await starsAround({ data: { point, planets: false } });
      if (run !== findRun.current) return;
      const rowQuery = new URLSearchParams(around.query).toString().replaceAll("+", "%20");
      setFound({
        calls: [
          call,
          {
            label: `${star.object.canonical_name}'s row`,
            path: `/sky/nearby?${rowQuery}`,
            body: around.body,
          },
        ],
        notice,
      });
      const row =
        "error" in around.body
          ? null
          : around.body.data.find((s: NearbyStar) => starKey(s) === key);
      if (row) setFoundStars((list) => [...list.filter((s) => starKey(s) !== key), row]);
    } catch (error) {
      console.error(error);
      if (run === findRun.current) {
        setFound(
          (f) =>
            f && {
              ...f,
              notice: { tone: "error", text: "The app couldn't reach the Arcosmos API." },
            },
        );
      }
    } finally {
      if (run === findRun.current) setFinding(false);
    }
  }

  /**
   * A searched star beyond the nearby-stars catalogs: its object (GET /objects/{q}, or for a
   * planet the star it orbits), then
   * - one of the sky's brightest stars, which the map draws from Hipparcos (bright.ts);
   * - else one of the Gaia field's: its source in the octree's release, that source's record
   *   (GET /catalogs/{id}/records/{source_id}), where the octree placed it (field/place.ts),
   *   and the field star itself (FieldLoader.find).
   * Either is flown to and picked. `beyond` is what the nearby search said, which stands where
   * there's no field to look in.
   */
  async function findInField(query: string, run: number, nearbyCall: ApiCall, beyond: Notice) {
    const calls: ApiCall[] = [nearbyCall];
    const live = () => run === findRun.current;
    /** Ends the search: its calls listed, and what it says. */
    const stop = (notice: Notice | null) => {
      if (live()) setFound({ calls: [...calls], notice });
    };

    /** GET /objects/{identifier}, its call listed; null (and the search stopped) on an error. */
    const objectOf = async (identifier: string, label: string): Promise<ObjectBody | null> => {
      const { body } = await objectByDesignation({ data: { designation: identifier } });
      calls.push({ label, path: `/objects/${pathSegment(identifier)}`, body });
      if (!live()) return null;
      if ("error" in body) {
        stop({ tone: "error", text: body.error.message });
        return null;
      }
      return body;
    };
    const asked = await objectOf(query, `Object ${query}`);
    if (!asked) return;
    let object = asked;
    let notice: Notice | null = null;
    // A planet stands for the star it orbits, as in the nearby search.
    const host =
      asked.data.object_type === "planet"
        ? asked.data.relations.find((r) => r.relation === "orbits")?.object
        : undefined;
    if (host) {
      const star = await objectOf(host.id, `Host star ${host.canonical_name}`);
      if (!star) return;
      object = star;
      notice = {
        tone: "info",
        text: `${asked.data.canonical_name} is a planet, so the map flies to the star it orbits, ${star.data.canonical_name}.`,
      };
    }

    const name = object.data.canonical_name;
    // One of the sky's brightest stars: drawn from Hipparcos, Gaia's copy of it left out.
    const luminary = brightOf(object.data);
    if (luminary?.placed) {
      const position: Vec3 = [
        luminary.position[0] - centerFromSun[0],
        luminary.position[1] - centerFromSun[1],
        luminary.position[2] - centerFromSun[2],
      ];
      setGoTo((g) => ({ position, n: (g?.n ?? 0) + 1 }));
      measureRun.current++;
      lookupRun.current++;
      setMeasuring(false);
      setMeasurement(null);
      setSelected({ kind: "bright", key: luminary.key });
      if (!notice && luminary.star.object?.id !== object.data.id) {
        notice = {
          tone: "info",
          text: `The map draws ${name} as ${luminary.label}, the Hipparcos star it lists.`,
        };
      }
      return stop(notice);
    }
    /** Why the map can't draw it from Hipparcos, before why not from Gaia. */
    const unplaced = (why: React.ReactNode) =>
      luminary ? (
        <>
          The map can&rsquo;t draw {name} from Hipparcos: {luminary.reason}. {why}
        </>
      ) : (
        why
      );

    const sample = await locator.current?.sample();
    if (!live()) return;
    if (!sample) return stop({ ...beyond, text: unplaced(beyond.text) });
    const { release } = sample;
    const sources = sourcesIn(object.data, release);
    if (sources.length === 0) {
      const dr3 = release === "Gaia DR4" && sourcesIn(object.data, "Gaia DR3").length > 0;
      return stop({
        tone: "info",
        text: unplaced(
          dr3
            ? `${name}'s Gaia DR3 source has no probable match in Gaia DR4, whose stars the map draws, so the map can't place it.`
            : `The API knows no ${release} source for ${name}, so the map can't place it among ${release}'s stars.`,
        ),
      });
    }
    const found = await sourceInField(name, sources, sample, locator, calls, live);
    if (!found) return;
    if ("why" in found) return stop({ tone: "info", text: unplaced(found.why) });
    const { pick } = found;
    setGoTo((g) => ({ position: pick.star.record.position, n: (g?.n ?? 0) + 1 }));
    measureRun.current++;
    setMeasuring(false);
    setMeasurement(null);
    setExtraCatalogs((prev) => mergeCatalogs([prev, object.metadata.catalogs, found.catalogs]));
    if (Number.isNaN(pick.star.record.absG)) {
      notice = {
        tone: "info",
        text: `${release} has no G magnitude for ${name}, so the map doesn't draw it: the ring marks where it is.`,
      };
    }
    stop(notice);
    void pickField(pick, object);
  }

  // A star named in the URL (?q=): fly to it once the page is up.
  const findRef = useRef(find);
  findRef.current = find;
  useEffect(() => {
    if (q) void findRef.current(q);
  }, [q]);

  function toggleMeasuring(on: boolean) {
    measureRun.current++;
    setMeasuring(on);
    setMeasurement(null);
  }

  function clear() {
    toggleMeasuring(false);
    lookupRun.current++;
    setSelected(null);
  }

  // The map's own stars, the sky's brightest but those it draws already, and the Sun among
  // them, each drawn as every other star is.
  const brightStars = useMemo(
    () => brightMapStars(luminaries, new Set(byKey.keys()), centerFromSun),
    [luminaries, byKey, centerFromSun],
  );
  const ownStars = useMemo(
    () => [...mapStars, ...brightStars, sunStar(center)],
    [mapStars, brightStars, center],
  );

  // The landmarks, named wherever there's room (landmarks.ts): the map's own stars by name,
  // and once the field is ready, the rest (fieldLandmark), each looked for once.
  const ownNamed = useMemo(() => ownLandmarks(ownStars), [ownStars]);
  const [elsewhere, setElsewhere] = useState<{
    /** Each name looked for: its star, or null where the map can't place it. */
    found: ReadonlyMap<string, MapStar | null>;
    calls: ApiCall[];
  }>({ found: new Map(), calls: [] });
  // One at a time: each answer moves this on to the next name.
  const wanted = ownNamed.missing.find((name) => !elsewhere.found.has(name)) ?? null;
  const fieldLandmarkRef = useRef(fieldLandmark);
  fieldLandmarkRef.current = fieldLandmark;
  useEffect(() => {
    if (!fieldReady || !wanted) return;
    let live = true;
    void (async () => {
      const sample = await locator.current?.sample();
      if (!live || !sample) return;
      const calls: ApiCall[] = [];
      let star: MapStar | null = null;
      try {
        star = await fieldLandmarkRef.current(wanted, sample, calls, () => live);
      } catch (error) {
        console.warn(`The landmark ${wanted} didn't load:`, error);
      }
      if (!live) return;
      setElsewhere((e) => ({
        found: new Map([...e.found, [wanted, star]]),
        calls: [...e.calls, ...calls],
      }));
    })();
    return () => {
      live = false;
    };
  }, [fieldReady, wanted]);
  const landmarks = useMemo(
    () => [
      ...ownNamed.found,
      ...[...elsewhere.found.values()].filter((s): s is MapStar => s !== null),
    ],
    [ownNamed, elsewhere],
  );

  /**
   * A landmark the map's own stars don't name: its object (GET /objects/{name}), then one of
   * the sky's brightest that the map draws, else its star in the Gaia field (sourceInField),
   * named as the landmark is. Null where the map can't place it: the reason is logged, since
   * nobody asked for it.
   */
  async function fieldLandmark(
    name: string,
    sample: FieldSample,
    calls: ApiCall[],
    live: () => boolean,
  ): Promise<MapStar | null> {
    const { body } = await objectByDesignation({ data: { designation: name } });
    calls.push({ label: `Landmark ${name}`, path: `/objects/${pathSegment(name)}`, body });
    if (!live()) return null;
    if ("error" in body) {
      console.info(`The landmark ${name} isn't drawn: ${body.error.message}`);
      return null;
    }
    const luminary = brightOf(body.data);
    const drawn = luminary
      ? ownStars.find((s) => s.key === luminary.key || s.key === luminary.nearbyKey)
      : undefined;
    if (drawn) return { ...drawn, label: name };
    const found = await sourceInField(
      name,
      sourcesIn(body.data, sample.release),
      sample,
      locator,
      calls,
      live,
    );
    if (!found) return null;
    if ("why" in found) {
      console.info(`The landmark ${name} isn't drawn. ${found.why || "It has no source here."}`);
      return null;
    }
    setExtraCatalogs((prev) => mergeCatalogs([prev, body.metadata.catalogs, found.catalogs]));
    return fieldMapStar(found.pick.star, name);
  }

  // The picked star, for flying to it (Enter): a field star, or a found one.
  const extra = useMemo<MapStar[]>(() => {
    if (selected?.kind === "field") {
      const named = selected.lookup?.status === "found" || selected.sourceId !== null;
      return [fieldMapStar(selected.star, named ? fieldTitle(selected) : "")];
    }
    if (selected?.kind === "found") return [foundMapStar(selected.center, center)];
    return [];
  }, [selected, center]);

  const scene: Scene = useMemo(
    () => ({
      stars: ownStars,
      bulk: null,
      radiusPc: echo.radius.pc,
      sun,
      selected: selected?.key ?? null,
      hovered: null,
      measure:
        picked && measurement
          ? {
              from: starKey(picked),
              to: starKey(measurement.to),
              label:
                measurement.status === "done" ? `${measurement.body.data.distance.value} pc` : null,
            }
          : null,
      extra,
      landmarks,
    }),
    [ownStars, echo.radius.pc, sun, selected, picked, measurement, extra, landmarks],
  );

  const catalogs = mergeCatalogs([
    first.metadata.catalogs,
    "error" in bright ? [] : bright.metadata.catalogs,
    extraCatalogs,
  ]);
  const brightParams = new URLSearchParams(BRIGHT_QUERY).toString().replaceAll("+", "%20");
  const calls: ApiCall[] = [
    {
      label: "Nearby stars",
      path: `/objects/${pathSegment(center.object.canonical_name)}/nearby?${nearbyQuery(query)}`,
      body: first,
    },
    { label: "Brightest stars", path: `/stars/bright?${brightParams}`, body: bright },
    ...(lookupCall ? [lookupCall] : []),
    ...(distanceCall ? [distanceCall] : []),
    ...(found?.calls ?? []),
    ...elsewhere.calls,
    ...exploration.calls,
    {
      label: "Gaia field",
      path: FIELD_BASE,
      body: null,
      content: <FieldRequestsView log={fieldLog} base={FIELD_BASE} />,
    },
  ];

  const notices: Notice[] = [
    ...(found?.notice ? [found.notice] : []),
    ...("error" in bright
      ? [
          {
            tone: "error" as const,
            text: `The sky's brightest stars, which the map draws from Hipparcos, didn't load: ${bright.error.message}`,
          },
        ]
      : []),
    ...(fieldState === "unavailable"
      ? [
          {
            tone: "info" as const,
            text: "The Gaia field isn't served here yet, so the map draws the nearby-stars catalogs' stars alone.",
          },
          ...explorationNotices(exploration.status, mapped.length - stars.length),
        ]
      : []),
  ];

  const sourceName = (id: string) => catalogs.find((c) => c.id === id)?.name ?? id;
  const close = (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label="Clear the pick"
      title="Clear the pick (Esc)"
      onClick={clear}
      className="ml-auto text-muted-foreground"
    >
      <XIcon />
    </Button>
  );
  const common = {
    origin,
    calls,
    callsExtra: <FieldRequestCount log={fieldLog} />,
  };
  let header: PanelHeader;
  if (selected?.kind === "field") {
    const object = selected.lookup?.status === "found" ? selected.lookup.body.data : null;
    header = {
      ...common,
      eyebrow: `${selected.release} star`,
      title: fieldTitle(selected),
      badge: (
        <>
          {object && <TypeBadge type={object.object_type} />}
          {close}
        </>
      ),
      subtitle:
        object && selected.sourceId !== null
          ? designationOf(selected.release, selected.sourceId)
          : undefined,
      note: fieldNote(selected),
      facts: fieldFacts(selected),
    };
  } else if (pickedBright) {
    const { star } = pickedBright;
    header = {
      ...common,
      eyebrow: "Bright star · Hipparcos",
      title: pickedBright.label,
      badge: (
        <>
          {star.object && <TypeBadge type={star.object.object_type} />}
          {close}
        </>
      ),
      subtitle: star.object ? `HIP ${star.hip}` : undefined,
      facts: brightFacts(pickedBright),
    };
  } else if (picked) {
    const ph = picked.photometry;
    const fromHip = ph.g_mag === null && ph.g_mag_from_hip !== null;
    const from = sourceName(picked.source.catalog);
    header = {
      ...common,
      eyebrow: "Picked star",
      title: starName(picked),
      badge: (
        <>
          {picked.object && <TypeBadge type={picked.object.object_type} />}
          {close}
        </>
      ),
      facts: [
        {
          label: "From the Sun",
          value: <QuantityValue q={picked.distance_from_sun} />,
          source: `Derived by the API from ${from}'s parallax: 1000 / parallax.`,
        },
        fromHip
          ? {
              label: "G (Hipparcos)",
              value: <QuantityValue q={ph.g_mag_from_hip} />,
              source: `${from}'s estimate from Hipparcos photometry.`,
            }
          : { label: "Gaia G", value: <QuantityValue q={ph.g_mag} />, source: from },
        {
          label: "Absolute G",
          value: <QuantityValue q={fromHip ? ph.absolute_g_mag_from_hip : ph.absolute_g_mag} />,
          source: "Derived by the API: G + 5 log₁₀(parallax / mas) − 10.",
        },
        {
          label: "Planets",
          value: picked.planet_count,
          source: "The NASA Exoplanet Archive's planets for this star.",
        },
      ],
    };
  } else if (selected?.kind === "found") {
    header = {
      ...common,
      eyebrow: "Found",
      title: selected.center.object.canonical_name,
      badge: (
        <>
          <TypeBadge type={selected.center.object.object_type} />
          {close}
        </>
      ),
      facts: [
        {
          label: "From the Sun",
          value: <QuantityValue q={selected.center.distance_from_sun} />,
          source: `From ${sourceName(selected.center.source.catalog)}.`,
        },
      ],
    };
  } else {
    const facts: Fact[] =
      fieldState === "unavailable"
        ? [
            { label: `Stars within ${radius}`, value: stars.length.toLocaleString("en-US") },
            {
              label: "With planets",
              value: stars.filter((s) => s.planet_count > 0).length.toLocaleString("en-US"),
            },
          ]
        : [
            {
              label: "Gaia stars",
              value: <FieldCount status={fieldStatus} of="total" />,
              source: `${sample?.release ?? "Gaia"}, as the map's octree holds them.`,
            },
            {
              label: "Drawn now",
              value: <FieldCount status={fieldStatus} of="drawn" />,
              source: "The brightest as seen from the camera, up to about two million at once.",
            },
            ...(sample?.maxDistancePc != null
              ? [
                  {
                    label: "Out to",
                    value: `${sample.maxDistancePc.toLocaleString("en-US")} pc`,
                    extra: `${Math.round(sample.maxDistancePc * LY_PER_PC).toLocaleString("en-US")} ly`,
                    source: sample.modelDistances
                      ? "From the Sun, at the distance that placed each star: its parallax's, or GSP-Phot's."
                      : "From the Sun, at 1000 / parallax.",
                  },
                ]
              : []),
            ...(sample?.minParallaxOverError != null
              ? [
                  {
                    label: "Parallax / error",
                    value: `≥ ${sample.minParallaxOverError}`,
                    source: sample.modelDistances
                      ? "A star whose corrected parallax is at least this many times its error is placed by it. Any other is placed by GSP-Phot's model distance, an estimate from its spectrum, parallax and photometry."
                      : "The octree keeps the stars whose distance is known to 20% or better.",
                  },
                ]
              : []),
          ];
    header = {
      ...common,
      eyebrow: `${sample?.release ?? "Gaia DR3"} around`,
      title: center.object.canonical_name,
      badge: <TypeBadge type={center.object.object_type} />,
      facts,
    };
  }

  const mapLabel = `A 3D map of the stars ${sample?.release ?? "Gaia DR3"} measured around the Sun, with the ${stars.length} stars of the nearby-stars catalogs within ${radius} named, and the sky's brightest stars from Hipparcos. The table below the map lists the nearby stars.`;

  return (
    <AppPage>
      <Viewport
        ref={mapRef}
        pending={pending}
        hideable
        panel={
          <ViewportPanel
            to="/apps/gaia"
            q={q}
            onSearch={(query) => void find(query)}
            pending={pending || finding}
            placeholder="Star name or Gaia/HIP ID"
            searchLabel="Star or planet to fly to"
            submitLabel="Fly to it"
            header={header}
            notices={notices}
            examples={examples}
            help={mapHelp}
          />
        }
      >
        <StarMap
          scene={scene}
          resetKey="sun"
          label={mapLabel}
          onPick={(key, fieldPick) => pick(key, fieldPick, "map")}
          onSettle={fieldReady ? undefined : exploration.explore}
          goTo={goTo}
          movie={movie}
          onMovie={setMovie}
          field={field}
          onFieldStatus={onFieldStatus}
          locator={locator}
        />
      </Viewport>

      <PageBody>
        <section id="star-details" className="flex scroll-mt-24 flex-col gap-3">
          <Card className={cn("px-5 py-5 sm:px-6", selected && "ring-1 ring-nebula/40")}>
            {selected?.kind === "field" ? (
              <FieldStarDetails selection={selected} sample={sample} onClose={clear} />
            ) : pickedBright ? (
              <BrightStarDetails luminary={pickedBright} catalogs={catalogs} onClose={clear} />
            ) : picked ? (
              <StarDetails
                star={picked}
                catalogs={catalogs}
                measuring={measuring}
                measurement={measurement}
                onMeasure={toggleMeasuring}
                onClose={clear}
              />
            ) : selected?.kind === "found" ? (
              <CenterDetails
                center={selected.center}
                catalogs={catalogs}
                eyebrow="Found"
                onClose={clear}
              />
            ) : (
              <CenterDetails center={center} catalogs={catalogs} eyebrow="The origin" />
            )}
          </Card>
        </section>

        <Legend radius={radius} sample={sample} />

        {stars.length > 0 && (
          <section className="flex flex-col gap-3">
            <PanelHeading count={stars.length}>Stars within {radius} of the Sun</PanelHeading>
            <p className="max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
              The nearby-stars catalogs&rsquo; stars the map names, nearest first, as the API orders
              them. Distances are derived by the API from parallaxes. Magnitudes are Gaia&rsquo;s,
              as each star&rsquo;s catalog publishes them, and absolute G is derived from G and the
              parallax.
            </p>
            <Card className="py-0">
              <StarTable
                stars={stars}
                centerName={center.object.canonical_name}
                selected={selected?.key ?? null}
                onPick={(key) => pick(key, null, "table")}
              />
            </Card>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <PanelHeading count={catalogs.length}>Catalogs and how to cite them</PanelHeading>
          <ul className="grid gap-3 md:grid-cols-2">
            {catalogs.map((c) => (
              <li key={c.id} className="flex">
                <CatalogCard catalog={c} />
              </li>
            ))}
          </ul>
        </section>
      </PageBody>
    </AppPage>
  );
}
