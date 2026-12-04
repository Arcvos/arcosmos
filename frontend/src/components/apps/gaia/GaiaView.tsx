import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CatalogInfo } from "api/rpc";
import { XIcon } from "lucide-react";
import { cn } from "cn";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { CatalogCard, PanelHeading, TypeBadge } from "#/components/apps/parts";
import type { Example } from "#/components/apps/SearchForm";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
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
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { FIELD_BASE, type FieldHidden, type FieldState, type FieldStatus } from "./field/loader";
import type { FieldSample } from "./field/octree";
import { fieldMapStar, type FieldPick } from "./field/pick";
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
import type { Scene } from "./map";
import { StarMap } from "./StarMap";
import { CenterDetails, StarDetails, type Measurement } from "./StarDetails";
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
import type { GaiaResult, NearbyBody, NearbyCenter, NearbyStar } from "./types";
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
 * catalogs'), a Gaia field star, or a star searched for that the map doesn't draw as its own.
 */
type Selection =
  | { kind: "star"; key: string }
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
        which add names, planets, and the bright stars Gaia can&rsquo;t measure. Gaia&rsquo;s own
        copies of them are left out, so none is drawn twice. The Sun, in no catalog, is drawn by
        Casagrande &amp; VandenBerg (2018)&rsquo;s absolute G and color.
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

/**
 * The Gaia field's counts (field/loader.ts), each read from the status itself
 * (field/status.ts), so their updates re-render them, not the app.
 */
function FieldCount({ status, of }: { status: FieldStatusStore; of: "total" | "drawn" }) {
  const current = useSyncExternalStore(status.subscribe, status.get, () => null);
  if (!current || current.state !== "ready") return <>Loading…</>;
  return <>{current[of].toLocaleString("en-US")}</>;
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

  // The Gaia field (field/): every star of the octree, drawn around the map's own, which it
  // leaves out by Gaia DR3 id (a DR4 octree gives each star's DR3 counterpart). Its state is the app's; its counts and requests only what
  // shows them (field/status.ts, field/requests.ts).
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
    return { spheres, ids };
  }, [stars, foundStars, centerFromSun, echo.radius.pc]);
  const field = useMemo(
    () => ({ base: FIELD_BASE, hidden: fieldHidden, log: fieldLog }),
    [fieldHidden, fieldLog],
  );

  // Without the field (it isn't hosted in production yet), the map loads the nearby-stars
  // catalogs' stars around wherever the camera settles, as the stellar neighborhood does.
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
    call: ApiCall;
    notice: Notice | null;
    /** The found star's own row, asked for when the map didn't draw it. */
    row?: ApiCall;
  } | null>(null);
  const findRun = useRef(0);

  // A searched star the map didn't draw has loaded around where the camera settled: it's
  // one of the map's own now.
  if (selected?.kind === "found" && byKey.has(selected.key)) {
    setSelected({ kind: "star", key: selected.key });
  }

  const picked = selected?.kind === "star" ? (byKey.get(selected.key) ?? null) : null;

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
   * octree's release) as its node's ids load, then by what the API knows of that designation.
   */
  async function pickField(pick: FieldPick) {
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
    setSelected(own && key ? { kind: "star", key } : null);
    if (from === "table") mapRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  /** Flies to a star searched in the box or named in the URL, and picks it. */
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
        setFound({ call, notice: { tone: "error", text: body.error.message } });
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
      setFound({ call, notice });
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
        call,
        notice,
        row: {
          label: `${star.object.canonical_name}'s row`,
          path: `/sky/nearby?${rowQuery}`,
          body: around.body,
        },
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

  // The map's own stars and the Sun among them, each drawn as every other star is.
  const ownStars = useMemo(() => [...mapStars, sunStar(center)], [mapStars, center]);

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
    }),
    [ownStars, echo.radius.pc, sun, selected, picked, measurement, extra],
  );

  const catalogs = mergeCatalogs([first.metadata.catalogs, extraCatalogs]);
  const calls: ApiCall[] = [
    {
      label: "Nearby stars",
      path: `/objects/${pathSegment(center.object.canonical_name)}/nearby?${nearbyQuery(query)}`,
      body: first,
    },
    ...(lookupCall ? [lookupCall] : []),
    ...(distanceCall ? [distanceCall] : []),
    ...(found ? [found.call] : []),
    ...(found?.row ? [found.row] : []),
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

  const mapLabel = `A 3D map of the stars ${sample?.release ?? "Gaia DR3"} measured around the Sun, with the ${stars.length} stars of the nearby-stars catalogs within ${radius} named. The table below the map lists those.`;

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
          />
        }
        bottom={() => (
          <p className="text-[11px] text-muted-foreground/80 sm:hidden">
            Drag to turn · Two fingers to pan and zoom · Tap a star to pick it
          </p>
        )}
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
        />
      </Viewport>

      <PageBody>
        <section id="star-details" className="flex scroll-mt-24 flex-col gap-3">
          <Card className={cn("px-5 py-5 sm:px-6", selected && "ring-1 ring-nebula/40")}>
            {selected?.kind === "field" ? (
              <FieldStarDetails selection={selected} sample={sample} onClose={clear} />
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
