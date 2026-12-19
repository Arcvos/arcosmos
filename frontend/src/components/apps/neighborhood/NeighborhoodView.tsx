import { useEffect, useMemo, useRef, useState } from "react";
import type { CatalogInfo } from "api/rpc";
import { CrosshairIcon, RulerIcon } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { distanceWords } from "#/components/apps/head-text";
import { CatalogCard, PanelHeading, ResolutionNote } from "#/components/apps/parts";
import type { Example } from "#/components/apps/SearchForm";
import { Card } from "#/components/ui/card";
import {
  ALL_RADIUS,
  LOCATE_QUERY,
  locateStar,
  MAX_PAGES,
  measureDistance,
  nearbyPage,
  PAGE_SIZE,
} from "#/server/neighborhood";
import type { Measurement, MeasureTarget } from "#/components/apps/pick/MeasureBox";
import { nearbyStarInfo } from "#/components/apps/pick/nearbyStar";
import { inLightYears } from "#/components/apps/pick/starInfo";
import { StarPick } from "#/components/apps/pick/StarPick";
import { CardPart, Tile } from "#/components/apps/viewport/card";
import { MILKY_WAY_CREDIT } from "#/components/apps/viewport/Interface";
import type { Fact } from "#/components/apps/viewport/overlay";
import { AppPage, PageBody, Viewport } from "#/components/apps/viewport/Viewport";
import {
  ViewportPanel,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { CenterDetails } from "./CenterDetails";
import { Filters, type MapSearch } from "./Filters";
import type { Scene } from "./map";
import { starDistance } from "./camera";
import { StarMap } from "./StarMap";
import { StarTable } from "./StarTable";
import { useAllStars, useBulkRecords, type AllStarsState } from "./useAllStars";
import { useExploration, type ExploreStatus } from "./useExploration";
import {
  centerKey,
  centerPosition,
  ringStep,
  starKey,
  starName,
  toMapStars,
  type Rgb,
  type Vec3,
} from "./stars";
import type { MorePage, NearbyBody, NeighborhoodResult, NearbyStar } from "./types";

/** A star as measuring names it. */
const asTarget = (star: NearbyStar): MeasureTarget => ({
  key: starKey(star),
  name: starName(star),
  objectId: star.object?.id ?? null,
});

/** The center isn't among the results, and the API gives no photometry for it: drawn white. */
const CENTER_COLOR: Rgb = [240, 244, 255];

function mergeCatalogs(lists: CatalogInfo[][]) {
  const byId = new Map<string, CatalogInfo>();
  for (const list of lists) for (const c of list) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** A query string for the nearby route, as the server function sent it. */
export function nearbyQuery(query: NeighborhoodResult["query"], cursor?: string) {
  const params = new URLSearchParams({ radius: query.radius, limit: query.limit });
  if ("has_planets" in query && query.has_planets) params.set("has_planets", query.has_planets);
  if (cursor) params.set("cursor", cursor);
  return params.toString().replaceAll("+", "%20");
}

function Legend({ centerName }: { centerName: string }) {
  const item = "flex items-center gap-2.5";
  return (
    <section className="flex flex-col gap-3 text-[13px] leading-relaxed text-muted-foreground">
      <PanelHeading>Reading the map</PanelHeading>
      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        <li className={item}>
          <span className="size-2.5 shrink-0 rounded-full bg-[#ffd9b0] shadow-[0_0_6px_2px_rgb(255_190_130/0.5)]" />
          A star, colored by its BP − RP and sized by its absolute G
        </li>
        <li className={item}>
          <span className="size-2.5 shrink-0 rounded-full border-[1.5px] border-[#d6def0]" />
          No Gaia G, so no brightness to size it by
        </li>
        <li className={item}>
          <span className="size-3 shrink-0 rounded-full border-[1.5px] border-nebula-soft" />
          Has planets in the NASA Exoplanet Archive
        </li>
        <li className={item}>
          <span className="size-3 shrink-0 rounded-full border border-dashed border-[#d6def0] opacity-70" />
          Parallax error over 20%: distance uncertain
        </li>
      </ul>
      <p className="max-w-[80ch]">
        Each star sits at its published position, at the distance the API derives from its parallax
        (1000 / parallax), with no proper motion applied. The grid lies parallel to the galactic
        plane through {centerName}, its rings are light-years from it, and up is galactic north. A
        button beside the map stands each star on a line down to that plane, to read its height
        above it. Colors are the blackbody color of a main-sequence star with that BP − RP, and
        sizes follow the absolute magnitude: both are a picture, not a measurement.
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

/** The map's keys and gestures, for the ? popover. */
function mapHelp(): HelpItem[] {
  return [
    { keys: "Drag", does: "Turn" },
    { keys: "Shift + drag", does: "Pan (two fingers on a touch screen)" },
    { keys: "Scroll", does: "Zoom (pinch on a touch screen)" },
    { keys: "W A S D", does: "Move along the galactic plane, Shift for faster" },
    { keys: "Q E", does: "Down and up (or right-drag)" },
    { keys: "Arrow keys", does: "Turn" },
    { keys: "Double-click", does: "Fly to a star (double-tap, or Enter on the picked one)" },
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
        text: `Also drawing ${extra.toLocaleString("en-US")} stars loaded around where you've flown. The table lists the search's own.`,
      },
    ];
  }
  return [];
}

/** Short notes on the "All" option's stars (useAllStars.ts): loading, failed, or drawn. */
function allNotices(
  state: AllStarsState,
  recordError: string | null,
  nearest: number,
  centerName: string,
  planets: boolean,
): Notice[] {
  const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
  const notices: Notice[] = [];
  if (state.error) {
    notices.push({
      tone: "error",
      text: `Every star didn't load: ${state.error} The map shows the nearest to ${centerName}.`,
    });
  } else if (!state.all) {
    notices.push({
      tone: "info",
      text: `Loading every star in the nearby-stars catalogs${state.received ? `: ${mb(state.received)} so far` : ""}.`,
    });
  } else {
    notices.push({
      tone: "info",
      text: `Drawing every ${planets ? "planet host" : "star"} in CNS5 and GCNS, out to about 408 ly from the Sun (${mb(state.all.bytes)}). The table lists the ${nearest.toLocaleString("en-US")} nearest the map's center.`,
    });
  }
  if (recordError)
    notices.push({ tone: "error", text: `The picked star's details didn't load: ${recordError}` });
  return notices;
}

/**
 * Short notes on what the map leaves out: stars still loading, stars past the pages drawn, a
 * failed page, the catalog's edge.
 */
function noticesFor(
  first: NearbyBody,
  shown: number,
  loading: boolean,
  failed: { page: number; message: string } | null,
  radius: string,
  planets: boolean,
): Notice[] {
  const { page, coverage, center } = first.metadata;
  const notices: Notice[] = [];
  if (failed) {
    notices.push({
      tone: "error",
      text: `Page ${failed.page} of the stars didn't load: ${failed.message} The map shows the rest.`,
    });
  } else if (loading) {
    notices.push({
      tone: "info",
      text: `Loading the rest of the stars: ${shown.toLocaleString("en-US")} of ${page.total.toLocaleString("en-US")} so far.`,
    });
  } else if (page.total > shown) {
    notices.push({
      tone: "info",
      text: `Drawing the nearest ${shown.toLocaleString("en-US")} of ${page.total.toLocaleString("en-US")} (at most ${MAX_PAGES} pages of ${PAGE_SIZE.toLocaleString("en-US")}). A smaller radius, or only stars with planets, shows them all.`,
    });
  }
  if (!coverage.sphere_inside_volume) {
    notices.push({
      tone: "info",
      text: `Part of this sphere lies beyond the catalog, about ${coverage.volume_radius_pc} pc from the Sun, so stars there are missing.`,
    });
  }
  if (page.total === 0) {
    notices.push({
      tone: "info",
      text: `No ${planets ? "planet hosts lie" : "stars lie"} within ${radius} of ${center.object.canonical_name}. Try a wider radius.`,
    });
  }
  return notices;
}

/** The map with its interface, then its center, the legend, the table and the catalogs. */
export function NeighborhoodView({
  q,
  search,
  result,
  first,
  pending,
  examples,
}: {
  /** The query in the URL; none for the default center. */
  q: string | undefined;
  search: MapSearch;
  result: NeighborhoodResult;
  first: NearbyBody;
  pending: boolean;
  examples?: Example[];
}) {
  const { origin, query } = result;
  const { center, target, resolution, query: echo } = first.metadata;
  const radius = query.radius;
  // The "All" option: every star in the table is drawn from GET /stars/all (useAllStars.ts).
  // The search's first page, the nearest stars to the center, still fills the table.
  const everything = search.radius === ALL_RADIUS;

  // The pages after the first, loaded here after the page renders (nearbyPage), each drawn as
  // it arrives; `unreachable` is the page a request for which failed outright.
  const [more, setMore] = useState<MorePage[]>([]);
  const [loading, setLoading] = useState(!everything && Boolean(first.metadata.page.next_cursor));
  const [unreachable, setUnreachable] = useState<number | null>(null);

  const failedIndex = more.findIndex((m) => "error" in m.body);
  const loaded = useMemo(() => more.flatMap((m) => ("error" in m.body ? [] : [m.body])), [more]);
  const stars = useMemo(() => [first, ...loaded].flatMap((body) => body.data), [first, loaded]);
  const failedBody = failedIndex >= 0 ? more[failedIndex].body : null;
  const failed =
    failedBody && "error" in failedBody
      ? { page: failedIndex + 2, message: failedBody.error.message }
      : unreachable !== null
        ? { page: unreachable, message: "The app couldn't reach the Arcosmos API." }
        : null;

  // The center's place from the Sun, and the Sun as the map places it: that, reversed.
  const centerFromSun = useMemo(() => centerPosition(center), [center]);
  const sun = useMemo(() => centerFromSun.map((v) => -v) as Vec3, [centerFromSun]);

  // Stars loaded around wherever the camera settles, beyond the search's sphere. The map
  // draws them with the search's; the table, the counts and the notices stay the search's.
  // The center's own row too: the center is drawn apart (map.ts), never as one of the stars.
  const searchedKeys = useMemo(
    () => new Set([...stars.map(starKey), centerKey(center)]),
    [stars, center],
  );
  const exploration = useExploration({
    resetKey: result,
    sun,
    radiusPc: echo.radius.pc,
    planets: Boolean(search.planets),
    searchedKeys,
  });
  const mapped = useMemo(
    () =>
      exploration.explored.length === 0
        ? stars
        : [...stars, ...exploration.explored.filter((s) => !searchedKeys.has(starKey(s)))],
    [stars, exploration.explored, searchedKeys],
  );

  const byKey = useMemo(() => new Map(mapped.map((s) => [starKey(s), s])), [mapped]);
  const mapStars = useMemo(() => toMapStars(mapped, center), [mapped, center]);

  // Every star, for the "All" option, and the records of those picked (useAllStars.ts).
  const allState = useAllStars({
    enabled: everything,
    origin: centerFromSun,
    skip: searchedKeys,
    planets: Boolean(search.planets),
  });
  const bulk = allState.bulk;
  const bulkRecords = useBulkRecords({ bulk, sun, resetKey: result });
  const { fetchRecord } = bulkRecords;

  // The movie (movie.ts) tours every star, so it plays on the "All" option: asked for on
  // another radius, the map switches to "All" and the movie waits for its stars, as it does
  // while they load. A failed load gives it up.
  const navigate = useNavigate();
  const [movie, setMovie] = useState<"off" | "waiting" | "on">("off");
  function onMovie(on: boolean) {
    if (!on) setMovie("off");
    else if (everything) setMovie(bulk ? "on" : "waiting");
    else {
      setMovie("waiting");
      void navigate({
        to: "/apps/neighborhood",
        search: { q, radius: ALL_RADIUS, planets: search.planets },
      });
    }
  }
  useEffect(() => {
    if (movie !== "waiting") return;
    if (everything && bulk) setMovie("on");
    else if (allState.error) setMovie("off");
  }, [movie, everything, bulk, allState.error]);

  const [selected, setSelected] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [distanceCall, setDistanceCall] = useState<ApiCall | null>(null);
  const [extraCatalogs, setExtraCatalogs] = useState<CatalogInfo[]>([]);
  const measureRun = useRef(0);
  const mapRef = useRef<HTMLDivElement>(null);

  // A star searched in the box: the map flies to it (goTo) and picks it, at once if it's
  // drawn, else once the stars loaded around it on arrival hold it (seeking).
  const [goTo, setGoTo] = useState<{ position: Vec3; n: number } | null>(null);
  const [seeking, setSeeking] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{ call: ApiCall; notice: Notice | null } | null>(null);
  const findRun = useRef(0);

  // A new search keeps the map (and full screen) but starts the picks and pages over.
  const [shown, setShown] = useState(result);
  if (shown !== result) {
    setShown(result);
    setSelected(null);
    setMeasuring(false);
    setMeasurement(null);
    setDistanceCall(null);
    setExtraCatalogs([]);
    setMore([]);
    setLoading(!everything && Boolean(first.metadata.page.next_cursor));
    setUnreachable(null);
    setGoTo(null);
    setSeeking(null);
    setFinding(false);
    setFound(null);
  }
  useEffect(() => {
    measureRun.current++;
    findRun.current++;
  }, [result]);

  // The rest of the sphere, a page at a time, up to MAX_PAGES in all. A new search stops it.
  useEffect(() => {
    let cursor: string | null = first.metadata.page.next_cursor;
    if (!cursor || everything) return;
    let cancelled = false;
    const target = first.metadata.target.id;
    void (async () => {
      const pages: MorePage[] = [];
      try {
        while (cursor && pages.length < MAX_PAGES - 1) {
          const page: MorePage = await nearbyPage({ data: { target, query, cursor } });
          if (cancelled) return;
          pages.push(page);
          setMore([...pages]);
          cursor = "error" in page.body ? null : page.body.metadata.page.next_cursor;
        }
      } catch (error) {
        console.error(error);
        if (!cancelled) setUnreachable(pages.length + 2);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [first, query, everything]);

  // The searched star has loaded: pick it.
  if (seeking && (byKey.has(seeking) || (bulk?.find(seeking) ?? -1) >= 0)) {
    setSeeking(null);
    setSelected(seeking);
    setMeasuring(false);
    setMeasurement(null);
  }

  const picked = selected
    ? (byKey.get(selected) ?? bulkRecords.records.get(selected) ?? null)
    : null;

  // A star of the bulk set picked: fetch its full record.
  useEffect(() => {
    if (selected && bulk && !byKey.has(selected)) void fetchRecord(selected);
  }, [selected, bulk, byKey, fetchRecord]);

  async function measure(from: NearbyStar, star: NearbyStar) {
    const run = ++measureRun.current;
    const to = asTarget(star);
    if (!from.object || !to.objectId) {
      setMeasurement({
        to,
        status: "error",
        message: `${to.name} has no Arcosmos object, so the API can't name it to measure to.`,
      });
      return;
    }
    setMeasurement({ to, status: "pending" });
    try {
      const { body } = await measureDistance({ data: { from: from.object.id, to: to.objectId } });
      if (run !== measureRun.current) return;
      setDistanceCall({
        label: "Distance",
        path: `/objects/${from.object.id}/distance/${to.objectId}`,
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

  function pick(key: string | null, from: "map" | "table") {
    setSeeking(null);
    setFound((f) => f && { ...f, notice: null });
    if (measuring && picked && key && key !== selected) {
      const to = byKey.get(key) ?? bulkRecords.records.get(key);
      if (to) {
        void measure(picked, to);
        return;
      }
      // One of the bulk set, whose object its record names: measured to once that's here,
      // unless another star was clicked or the measurement ended meanwhile.
      const run = ++measureRun.current;
      setMeasurement(null);
      void fetchRecord(key).then((star) => {
        if (star && run === measureRun.current) void measure(picked, star);
      });
      return;
    }
    if (measuring && !key) return; // a click on empty space doesn't end a measurement
    setSelected(key);
    // Ends the measurement, and drops its answer if it's still on its way: it would be drawn
    // from the star picked now.
    toggleMeasuring(false);
    if (from === "table") mapRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  /**
   * Flies to a star searched in the box and picks it, as a double-click does. The map keeps
   * its center, sphere and table: the stars around the searched one load on arrival
   * (useExploration.ts), as wherever the camera settles.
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
        setFound({ call, notice: { tone: "error", text: body.error.message } });
        return;
      }
      const { center: star, target: asked } = body.metadata;
      const here = centerPosition(center);
      const there = centerPosition(star);
      const position: Vec3 = [there[0] - here[0], there[1] - here[1], there[2] - here[2]];
      setGoTo((g) => ({ position, n: (g?.n ?? 0) + 1 }));
      // Load the stars there while the camera flies, so they're drawn when it arrives. Its
      // settling there then finds them loaded. With every star drawn, there's nothing to load.
      if (!everything) exploration.explore(position, starDistance(echo.radius.pc));
      measureRun.current++;
      setMeasuring(false);
      setMeasurement(null);
      // The map's own center is drawn apart from its stars, so it isn't picked.
      const key = star.object.id === center.object.id ? null : centerKey(star);
      const drawn = key !== null && (byKey.has(key) || (bulk?.find(key) ?? -1) >= 0);
      setSelected(drawn ? key : null);
      setSeeking(key && !drawn ? key : null);
      setFound({
        call,
        notice:
          star.via === "host_star"
            ? {
                tone: "info",
                text: `${asked.canonical_name} is a planet, so the map flies to the star it orbits, ${star.object.canonical_name}.`,
              }
            : null,
      });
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

  function toggleMeasuring(on: boolean) {
    measureRun.current++;
    setMeasuring(on);
    setMeasurement(null);
  }

  function clear() {
    toggleMeasuring(false);
    setSelected(null);
  }

  const scene: Scene = useMemo(
    () => ({
      stars: mapStars,
      bulk,
      radiusPc: echo.radius.pc,
      ringStepLy: ringStep(echo.radius.pc),
      center: { label: center.object.canonical_name, color: CENTER_COLOR },
      sun,
      ringHosts: !search.planets,
      selected,
      hovered: null,
      measure:
        picked && measurement
          ? {
              from: starKey(picked),
              to: measurement.to.key,
              label:
                measurement.status === "done" ? `${measurement.body.data.distance.value} pc` : null,
            }
          : null,
    }),
    [
      mapStars,
      bulk,
      echo.radius.pc,
      center.object.canonical_name,
      sun,
      search.planets,
      selected,
      picked,
      measurement,
    ],
  );

  const catalogs = mergeCatalogs([
    first.metadata.catalogs,
    ...loaded.map((b) => b.metadata.catalogs),
    allState.all?.catalogs ?? [],
    extraCatalogs,
  ]);
  const calls: ApiCall[] = [
    {
      label: more.length ? "Page 1" : "Nearby stars",
      path: `/objects/${pathSegment(q ?? center.object.canonical_name)}/nearby?${nearbyQuery(query)}`,
      body: first,
    },
    ...more.map((m, i) => ({
      label: `Page ${i + 2}`,
      path: `/objects/${target.id}/nearby?${nearbyQuery(query, m.cursor)}`,
      body: m.body,
    })),
    ...(everything
      ? [
          {
            label: "Every star",
            path: "/stars/all",
            body: null,
            binary: {
              summary: allState.all
                ? `An Apache Arrow stream of ${allState.all.count.toLocaleString("en-US")} stars, ${(allState.all.bytes / 1e6).toFixed(1)} MB: every row of the nearby-stars table, with its catalog and record, position, color, absolute magnitude, parallax over error, planet count and designations. pyarrow, polars and DuckDB read it directly.`
                : "An Apache Arrow stream of every star in the nearby-stars table, still loading.",
              file: "stars.arrow",
            },
          },
        ]
      : []),
    ...(bulkRecords.call ? [bulkRecords.call] : []),
    ...(distanceCall ? [distanceCall] : []),
    ...(found ? [found.call] : []),
    ...exploration.calls,
  ];

  // With every star, the counts are the table's, once it has loaded.
  const all = allState.all;
  const total = everything
    ? all
      ? search.planets
        ? all.hosts
        : all.count
      : null
    : first.metadata.page.total;
  const hosts = everything ? (all?.hosts ?? null) : stars.filter((s) => s.planet_count > 0).length;
  const planetCount = everything
    ? (all?.planetTotal ?? null)
    : stars.reduce((sum, s) => sum + s.planet_count, 0);
  const nearest = stars[0];
  const notices = [
    ...(found?.notice ? [found.notice] : []),
    ...(everything
      ? allNotices(
          allState,
          bulkRecords.error,
          stars.length,
          center.object.canonical_name,
          Boolean(search.planets),
        )
      : [
          ...noticesFor(first, stars.length, loading, failed, radius, Boolean(search.planets)),
          ...explorationNotices(exploration.status, mapped.length - stars.length),
        ]),
  ];
  const pickedExplored = picked !== null && !searchedKeys.has(starKey(picked));
  const count = (n: number | null) => (n === null ? "…" : n.toLocaleString("en-US"));
  const within = everything ? null : `within ${distanceWords(radius)}`;
  const facts: Fact[] = [
    search.planets
      ? {
          label: "Their planets",
          value: count(planetCount),
          source: "The NASA Exoplanet Archive's confirmed planets for these stars.",
        }
      : {
          label: "With planets",
          value: count(hosts),
          source: "Stars the NASA Exoplanet Archive lists at least one confirmed planet for.",
        },
    ...(nearest
      ? [
          {
            label: "Nearest",
            value: starName(nearest),
            extra: `${inLightYears(nearest.distance).value} light-years`,
            source: `Derived by the API from parallaxes. As computed: ${nearest.distance.value} ${nearest.distance.unit} from ${center.object.canonical_name}.`,
          },
        ]
      : []),
  ];
  const header: PanelHeader = {
    lead: "Stellar neighborhood of",
    title: center.object.canonical_name,
    kind: "Stellar neighborhood",
    figure: {
      value: count(total),
      unit: `${search.planets ? (total === 1 ? "planet host" : "planet hosts") : total === 1 ? "star" : "stars"} ${within ?? "in the catalogs"}`,
      source: everything
        ? "Every row of the nearby-stars catalogs (CNS5 and GCNS), out to about 408 light-years from the Sun."
        : "Rows of the nearby-stars catalogs (CNS5 and GCNS), counted by the API.",
    },
    detail: everything ? "every star" : radius,
    note:
      center.via === "host_star"
        ? `${target.canonical_name} is a planet, so the map is centered on the star it orbits.`
        : undefined,
    facts,
    origin,
    calls,
  };

  const mapLabel = everything
    ? `A 3D map of every star in the nearby-stars catalogs${all ? `, ${count(all.count)}` : ""}, around ${center.object.canonical_name}. The table below the map lists the ${stars.length} nearest.`
    : `A 3D map of ${stars.length} stars within ${radius} of ${center.object.canonical_name}. The table below the map lists them.`;

  return (
    <AppPage>
      <Viewport
        ref={mapRef}
        pending={pending}
        hideable
        panel={
          <ViewportPanel
            to="/apps/neighborhood"
            q={q}
            keep={{ radius: search.radius, planets: search.planets }}
            onSearch={(query) => void find(query)}
            pending={pending || finding}
            placeholder="Star name or Gaia/HIP ID"
            searchLabel="Star or planet to fly to"
            submitLabel="Fly to it"
            header={header}
            notices={notices}
            examples={examples}
            help={mapHelp}
            fills
            credit={MILKY_WAY_CREDIT}
          >
            <CardPart>
              <Filters q={q} search={search} />
            </CardPart>
          </ViewportPanel>
        }
        pick={() =>
          picked && (
            <StarPick
              star={nearbyStarInfo(starKey(picked), picked, catalogs, "map")}
              // From the map's center, where that isn't the Sun, whose distance leads. A star
              // loaded around where the camera settled has its distance from there instead.
              facts={
                pickedExplored || center.position === null
                  ? []
                  : [
                      {
                        label: `From ${center.object.canonical_name}`,
                        value: `${inLightYears(picked.distance).value} ly`,
                        source: `Derived by the API from both stars' parallaxes. As computed: ${picked.distance.value} ${picked.distance.unit}.`,
                      },
                    ]
              }
              actions={
                picked.object && (
                  <>
                    <Tile
                      kind={measuring ? "on" : "plain"}
                      aria-pressed={measuring}
                      title="Measure the distance to another star"
                      onClick={() => toggleMeasuring(!measuring)}
                    >
                      <RulerIcon />
                      Measure
                    </Tile>
                    <Tile asChild>
                      <Link
                        to="/apps/neighborhood"
                        search={{
                          q: picked.object.id,
                          radius: search.radius,
                          planets: search.planets,
                        }}
                        title="Center the map on this star"
                      >
                        <CrosshairIcon />
                        Center here
                      </Link>
                    </Tile>
                  </>
                )
              }
              measuring={{
                on: measuring,
                measurement,
                hint: "Any star on the map or in the table under it",
                missed: null,
                set: toggleMeasuring,
              }}
              onClear={clear}
            />
          )
        }
      >
        <StarMap
          scene={scene}
          resetKey={`${center.object.id}:${echo.radius.pc}:${Boolean(search.planets)}`}
          label={mapLabel}
          onPick={(key) => pick(key, "map")}
          onSettle={everything ? undefined : exploration.explore}
          goTo={goTo}
          movie={movie === "on"}
          onMovie={onMovie}
        />
      </Viewport>

      <PageBody>
        <section className="flex flex-col gap-3">
          <ResolutionNote resolution={resolution} catalogs={catalogs} to="/apps/neighborhood" />
          <Card className="px-5 py-5 sm:px-6">
            <CenterDetails center={center} catalogs={catalogs} />
          </Card>
        </section>

        <Legend centerName={center.object.canonical_name} />

        {stars.length > 0 && (
          <section className="flex flex-col gap-3">
            <PanelHeading count={stars.length}>
              {everything ? `The ${count(stars.length)} nearest stars` : `Stars within ${radius}`}
            </PanelHeading>
            <p className="max-w-[72ch] text-sm leading-relaxed text-muted-foreground">
              {everything &&
                "The map draws every star in the catalogs; the table lists the nearest page of them. "}
              Nearest {center.object.canonical_name} first, as the API orders them. Distances are
              derived by the API from parallaxes. Magnitudes are Gaia's, as each star's catalog
              publishes them, and absolute G is derived from G and the parallax.
            </p>
            <Card className="py-0">
              <StarTable
                stars={stars}
                centerName={center.object.canonical_name}
                selected={selected}
                onPick={(key) => pick(key, "table")}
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
