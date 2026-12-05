import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  WaypointsIcon,
} from "lucide-react";
import { cn } from "cn";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { catalogShortName, formatDec, formatRa } from "#/components/apps/format";
import { Hint, ObjectLink, PanelHeading, TypeBadge } from "#/components/apps/parts";
import { AppPage, PageBody, PanelPage, Viewport } from "#/components/apps/viewport/Viewport";
import {
  ViewportPanel,
  type HelpItem,
  type Notice,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { constellationStar } from "#/server/constellations";
import { skyCenter, skyExtent } from "./chart";
import { Carousel, type CarouselItem } from "./Carousel";
import {
  figureStars,
  keepConstellation,
  loadConstellation,
  type ChartStar,
  type ConstellationData,
  type ResolvedEntry,
} from "./data";
import { FIGURES, MAGNITUDES_RETRIEVED, type Figure } from "./figures";
import { designationLabel } from "./names";
import { StarCard, type StarRecord } from "./StarCard";

/**
 * The page the view is on: the app's own (/apps/constellations, the first constellation), or a
 * constellation's (/constellations/orion). Picking a star stays on it; paging goes to the
 * next constellation's page.
 */
export type ConstellationsRoute = "/apps/constellations" | "/constellations/$key";

/** How many places either side of the one shown the carousel keeps a figure for. */
const REACH = 2;

/** The figure `by` places along the carousel, which wraps. */
function neighbor(index: number, by: number) {
  return FIGURES[(index + by + FIGURES.length) % FIGURES.length];
}

/** How many places a figure is from the one shown, the short way round the carousel. */
function offsetOf(index: number, shown: number) {
  const half = FIGURES.length / 2;
  return ((index - shown + half + FIGURES.length) % FIGURES.length) - half;
}

/** A point on the sky to the nearest minute of right ascension and degree: "5h 35m, −1°". */
function roughPosition({ ra, dec }: { ra: number; dec: number }) {
  const minutes = Math.round(ra * 4) % 1440;
  const degrees = Math.round(dec);
  const sign = degrees < 0 ? "−" : "+";
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m, ${sign}${Math.abs(degrees)}°`;
}

/** The carousel's keys and gestures, for the panel's help. */
function carouselHelp(): HelpItem[] {
  return [
    { keys: "← →", does: "The previous or next constellation" },
    { keys: "Swipe", does: "The same, on a touch screen" },
    { keys: "Click a star", does: "What the API knows about it" },
    { keys: "Esc", does: "Let go of the star" },
  ];
}

/**
 * A carousel of constellations across a Viewport: the one shown in the middle, drawn from
 * its stars' positions, each star named and a button, and its neighbors at the sides. Picking
 * one shows what the API knows about it in the inspector. Below, the stars as a table.
 */
export function ConstellationsView({
  route,
  index,
  data,
  pending,
  star,
}: {
  route: ConstellationsRoute;
  /** The constellation shown, as its place in FIGURES. */
  index: number;
  data: ConstellationData;
  pending: boolean;
  /** The picked star's designation, from the URL. */
  star: string | undefined;
}) {
  const figure = FIGURES[index];
  const navigate = useNavigate();
  const frame = useRef<HTMLDivElement>(null);
  const [records, setRecords] = useState<Record<string, StarRecord>>({});

  // The neighbors' stars, by constellation, as each arrives.
  const [nearby, setNearby] = useState<Record<string, ConstellationData>>({});

  const body = data.body;
  const entries = "data" in body ? body.data : null;
  const catalogs: CatalogInfo[] = "data" in body ? body.metadata.catalogs : [];

  const { resolved, stars } = useMemo(() => figureStars(figure, data), [figure, data]);

  const pickedIndex = star ? figure.stars.findIndex((s) => s.id === star) : -1;
  const picked = pickedIndex >= 0 && stars[pickedIndex] ? pickedIndex : null;
  const pickedId = picked === null ? null : (resolved[picked]?.object.id ?? null);

  const go = useCallback(
    (by: -1 | 1) =>
      void navigate({ to: "/constellations/$key", params: { key: neighbor(index, by).key } }),
    [navigate, index],
  );
  const pick = useCallback(
    (i: number | null) => {
      const search = i !== null ? { star: figure.stars[i].id } : {};
      const options = { search, replace: true, resetScroll: false };
      void (route === "/apps/constellations"
        ? navigate({ to: route, ...options })
        : navigate({ to: route, params: { key: figure.key }, ...options }));
    },
    [navigate, figure, route],
  );

  // A picked star's record, GET /objects/{id}, asked for once and kept.
  useEffect(() => {
    if (!pickedId || records[pickedId]) return;
    setRecords((prev) => ({ ...prev, [pickedId]: { status: "pending" } }));
    constellationStar({ data: pickedId }).then(
      (result) => setRecords((prev) => ({ ...prev, [pickedId]: { status: "done", body: result } })),
      () => setRecords((prev) => ({ ...prev, [pickedId]: { status: "error" } })),
    );
  }, [pickedId, records]);

  // The figures around this one load once each, so the carousel can draw them and paging
  // to one asks for nothing.
  useEffect(() => {
    keepConstellation(data);
    // The one shown is kept with them: once paged away from, it is a neighbor itself, and
    // without its stars at hand it would leave the carousel for a moment and be drawn anew.
    setNearby((prev) => (prev[data.key] === data ? prev : { ...prev, [data.key]: data }));
    let live = true;
    for (let by = -REACH; by <= REACH; by++) {
      if (by === 0) continue;
      const { key } = neighbor(index, by);
      loadConstellation(key).then(
        (loaded) => {
          if (live) setNearby((prev) => (prev[key] === loaded ? prev : { ...prev, [key]: loaded }));
        },
        () => {},
      );
    }
    return () => {
      live = false;
    };
  }, [index, data]);

  // In the figures' own order, so each keeps its element as it moves along the carousel.
  const items = useMemo(
    () =>
      FIGURES.flatMap((f, i): CarouselItem[] => {
        const offset = offsetOf(i, index);
        if (Math.abs(offset) > REACH) return [];
        if (offset === 0) return [{ figure: f, stars, offset }];
        const loaded = nearby[f.key];
        if (!loaded || "error" in loaded.body) return [];
        return [{ figure: f, stars: figureStars(f, loaded).stars, offset }];
      }),
    [index, stars, nearby],
  );

  // Left and right page the carousel, Escape lets go of the star, from anywhere but a
  // field, a menu or a sheet.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const within =
        "input, textarea, select, [contenteditable], [role=menu], [role=dialog], [role=tablist]";
      if (event.target instanceof Element && event.target.closest(within)) return;
      if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "ArrowRight") go(1);
      else if (event.key === "Escape" && picked !== null) pick(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, pick, picked]);

  const picker = <Picker index={index} />;

  if (!entries) {
    const message = "error" in body ? body.error.message : "The API's answer wasn't understood.";
    return (
      <PanelPage
        pending={pending}
        panel={<ViewportPanel inline search={picker} pending={pending} header={null} />}
      >
        <Alert variant="destructive" className="mx-auto max-w-3xl">
          <CircleAlertIcon />
          <AlertTitle>{figure.name}'s stars couldn't be looked up</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      </PanelPage>
    );
  }

  const placed = stars.flatMap((s, i) => (s ? [{ ...s, spec: figure.stars[i] }] : []));
  const missing = figure.stars.filter((_, i) => !stars[i]);
  const brightest = placed.reduce<(typeof placed)[number] | null>(
    (best, s) => (!best || s.spec.mag < best.spec.mag ? s : best),
    null,
  );
  const positions = placed.map((s) => s.position);

  const calls: ApiCall[] = [
    {
      label: `${figure.name}'s stars`,
      method: "POST",
      path: "/objects/resolve",
      request: { identifiers: data.identifiers },
      body,
    },
    ...resolved.flatMap((entry, i) => {
      const record = entry && records[entry.object.id];
      if (!entry || record?.status !== "done") return [];
      return [
        {
          label: stars[i]?.label ?? figure.stars[i].id,
          path: `/objects/${entry.object.id}`,
          body: record.body,
        },
      ];
    }),
  ];

  const notices: Notice[] = [];
  if (missing.length > 0) {
    notices.push({
      tone: "error",
      text: `${missing.length === 1 ? "One star isn't" : `${missing.length} stars aren't`} drawn, since the API gave no position: ${missing.map((s) => designationLabel(s.id)).join(", ")}.`,
    });
  }

  const header: PanelHeader = {
    eyebrow: `Constellation ${index + 1} of ${FIGURES.length}`,
    heading: "Constellation",
    title: figure.name,
    detail: figure.meaning,
    badge: (
      <Badge variant="outline" className="border-nebula/50 text-nebula-soft">
        {figure.meaning}
      </Badge>
    ),
    facts: [
      {
        label: "Stars drawn",
        value: placed.length,
        source:
          "The stars this figure joins. Which stars a figure is drawn from is a convention: the IAU defines only each constellation's boundary.",
      },
      ...(brightest
        ? [
            {
              label: "Brightest",
              value: brightest.label,
              extra: `${brightest.spec.band} ${brightest.spec.mag}`,
              source: `The figure's brightest star, by SIMBAD's ${brightest.spec.band} magnitude (read ${MAGNITUDES_RETRIEVED}).`,
            },
          ]
        : []),
      ...(positions.length > 1
        ? [
            {
              label: "Spans",
              value: `${Math.round(skyExtent(positions))}°`,
              source:
                "The widest angle between two of the figure's stars, computed by this page from their positions.",
            },
            {
              label: "Center",
              value: roughPosition(skyCenter(positions)),
              source:
                "The middle of the figure's stars, as right ascension and declination (ICRS), computed by this page.",
            },
          ]
        : []),
    ],
    origin: data.origin,
    calls,
  };

  const pickedEntry = picked === null ? null : resolved[picked];

  return (
    <AppPage>
      <Viewport
        ref={frame}
        pending={pending}
        panel={
          <ViewportPanel
            search={picker}
            pending={pending}
            header={header}
            notices={notices}
            help={carouselHelp}
          >
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              Pick a star to see what's known about it.
              <Hint label="What the chart shows">
                Each star sits at its published position, with north up and east to the left, as the
                sky is seen. Its size follows its apparent magnitude and its tint its B − V color,
                both SIMBAD's. The lines are a convention, and the stars they join are usually
                nowhere near each other in space. Behind them, the glow is the Milky Way where it
                really lies, from Gaia's map of the sky (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO); the faint
                points of light are decoration, not catalogued stars.
              </Hint>
            </p>
          </ViewportPanel>
        }
        bottom={() =>
          picked !== null && pickedEntry ? (
            <StarCard
              figure={figure}
              spec={figure.stars[picked]}
              label={stars[picked]?.label ?? figure.stars[picked].id}
              entry={pickedEntry}
              record={records[pickedEntry.object.id]}
              onClose={() => pick(null)}
            />
          ) : null
        }
      >
        <Carousel items={items} picked={picked} onPick={pick} onStep={go} />
      </Viewport>

      <PageBody>
        <section className="flex flex-col gap-3">
          <PanelHeading count={figure.stars.length}>The stars of {figure.name}</PanelHeading>
          <StarTable
            figure={figure}
            resolved={resolved}
            stars={stars}
            catalogs={catalogs}
            picked={picked}
            onPick={(i) => {
              pick(i);
              frame.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
          <p className="max-w-[80ch] text-xs leading-relaxed text-muted-foreground">
            Names, types and positions are the Arcosmos API's, printed as published, with no proper
            motion applied. Magnitudes are SIMBAD's (read {MAGNITUDES_RETRIEVED}), V unless marked
            G: the API doesn't hold them yet, so they come with the figure and only size the stars.
            The figure itself is a convention, one of several in use.
          </p>
        </section>
      </PageBody>
    </AppPage>
  );
}

/** The carousel's controls, in the panel's search row: back, every constellation, forward. */
export function Picker({ index }: { index: number }) {
  const previous = neighbor(index, -1);
  const next = neighbor(index, 1);
  return (
    <nav aria-label="Constellations" className="flex items-center gap-1">
      <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
        <Link
          to="/constellations/$key"
          params={{ key: previous.key }}
          aria-label={`Previous: ${previous.name}`}
          title={`${previous.name} (←)`}
        >
          <ChevronLeftIcon />
        </Link>
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="h-9 min-w-0 flex-1 justify-between gap-2 rounded-lg bg-card/70 px-3 font-normal dark:bg-card/70"
          >
            <span className="flex min-w-0 items-center gap-2">
              <WaypointsIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{FIGURES[index].name}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
              {index + 1} / {FIGURES.length}
              <ChevronDownIcon className="size-4" />
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[min(60vh,28rem)] w-64 overflow-y-auto">
          {FIGURES.map((f, i) => (
            <DropdownMenuItem key={f.key} asChild>
              <Link
                to="/constellations/$key"
                params={{ key: f.key }}
                className={cn(
                  "flex items-baseline justify-between gap-3",
                  i === index && "bg-muted/60",
                )}
              >
                <span className="text-sm text-foreground">{f.name}</span>
                <span className="text-xs text-muted-foreground">{f.meaning}</span>
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
        <Link
          to="/constellations/$key"
          params={{ key: next.key }}
          aria-label={`Next: ${next.name}`}
          title={`${next.name} (→)`}
        >
          <ChevronRightIcon />
        </Link>
      </Button>
    </nav>
  );
}

/** Every star of the figure, as the API resolved it: the chart's readable alternative. */
function StarTable({
  figure,
  resolved,
  stars,
  catalogs,
  picked,
  onPick,
}: {
  figure: Figure;
  resolved: (ResolvedEntry | null)[];
  stars: (ChartStar | null)[];
  catalogs: CatalogInfo[];
  picked: number | null;
  onPick: (index: number) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Star</TableHead>
            <TableHead>Designation</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Right ascension</TableHead>
            <TableHead>Declination</TableHead>
            <TableHead>Position from</TableHead>
            <TableHead className="text-right">Magnitude</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {figure.stars.map((spec, i) => {
            const entry = resolved[i];
            const position = entry?.position ?? null;
            return (
              <TableRow key={spec.id} data-state={picked === i ? "selected" : undefined}>
                <TableCell>
                  {entry ? (
                    <ObjectLink object={entry.object}>
                      {stars[i]?.label ?? entry.object.canonical_name}
                    </ObjectLink>
                  ) : (
                    <span className="text-muted-foreground">Not resolved</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{designationLabel(spec.id)}</TableCell>
                <TableCell>{entry && <TypeBadge type={entry.object.object_type} />}</TableCell>
                <TableCell className="font-mono text-xs whitespace-nowrap tabular-nums">
                  {position ? (
                    <span title={formatRa(position.ra)}>{position.ra}°</span>
                  ) : (
                    <span className="text-muted-foreground/60">—</span>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs whitespace-nowrap tabular-nums">
                  {position ? (
                    <span title={formatDec(position.dec)}>{position.dec}°</span>
                  ) : (
                    <span className="text-muted-foreground/60">—</span>
                  )}
                </TableCell>
                <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                  {position?.source
                    ? `${catalogShortName(position.source.catalog, catalogs)}${position.epoch !== null ? `, J${position.epoch}` : ""}`
                    : "—"}
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  {spec.mag}
                  {spec.band === "G" && <span className="text-muted-foreground"> G</span>}
                </TableCell>
                <TableCell className="text-right">
                  {stars[i] && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-muted-foreground"
                      onClick={() => onPick(i)}
                    >
                      Show
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
