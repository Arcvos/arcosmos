import { useMemo } from "react";
import type { CatalogInfo } from "api/rpc";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { CopyButton } from "#/components/apps/CopyButton";
import { PortraitCanvas, PortraitCaption } from "#/components/apps/portrait/ObjectPortrait";
import { portraitOf } from "#/components/apps/portrait/portrait";
import type { Example } from "#/components/apps/SearchForm";
import { AppPage, PageBody, PanelPage, Viewport } from "#/components/apps/viewport/Viewport";
import { ViewportPanel, type PanelHeader } from "#/components/apps/viewport/ViewportPanel";
import { Card } from "#/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { HIERARCHY_PAGE } from "#/server/objects";
import { ClassificationsPanel } from "./ClassificationsPanel";
import { IdentifiersPanel } from "./IdentifiersPanel";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { RadiusBlock } from "./RadiusBlock";
import { RelationsPanel } from "./RelationsPanel";
import { SourcesPanel } from "./SourcesPanel";
import { catalogShortName, formatDec, formatRa } from "#/components/apps/format";
import {
  Hint,
  ReferenceLink,
  ResolutionNote,
  SourceLabel,
  Stat,
  TypeBadge,
} from "#/components/apps/parts";
import type { ObjectBody, ObjectData, Related } from "./types";

/**
 * A resolved object. With a portrait (stars, brown dwarfs, neutron stars, black holes) it
 * fills a Viewport, the panel over it; without one the panel heads the page. Below come how
 * the query was resolved, an overview, and a tab per facet.
 */
export function ObjectView({
  q,
  query,
  origin,
  body,
  related,
  pending,
  examples,
}: {
  /** The query in the URL; none for the default object. */
  q: string | undefined;
  /** The query sent, for the API calls. */
  query: string;
  origin: string;
  body: ObjectBody;
  related: Related;
  pending: boolean;
  examples?: Example[];
}) {
  const object = body.data;
  const catalogs = body.metadata.catalogs;
  const planets = object.relations.filter((r) => r.relation === "orbited_by").length;
  const hierarchyTotal = [related.parents, related.members].reduce(
    (sum, b) => sum + ("data" in b ? b.metadata.page.total : 0),
    0,
  );
  const classificationList =
    "data" in related.classifications ? related.classifications.data : null;
  const classifications = classificationList?.length ?? 0;
  // Memoized: a new portrait object would restart its WebGL scene.
  const portrait = useMemo(
    () => portraitOf(object, classificationList ?? [], (id) => catalogShortName(id, catalogs)),
    [object, classificationList, catalogs],
  );

  const calls: ApiCall[] = [
    { label: "Object", path: `/objects/${pathSegment(query)}`, body },
    {
      label: "Classifications",
      path: `/objects/${object.id}/classifications`,
      body: related.classifications,
    },
    {
      label: "Members",
      path: `/objects/${object.id}/members?limit=${HIERARCHY_PAGE}`,
      body: related.members,
    },
    {
      label: "Parents",
      path: `/objects/${object.id}/parents?limit=${HIERARCHY_PAGE}`,
      body: related.parents,
    },
  ];

  const header: PanelHeader = {
    eyebrow: "Object lookup",
    title: object.canonical_name,
    badge: <TypeBadge type={object.object_type} />,
    note: object.object_type_source
      ? `Type from ${catalogShortName(object.object_type_source.catalog, catalogs)}`
      : undefined,
    summary: (
      <>
        {object.position && (
          <span className="font-mono text-[11px] whitespace-nowrap">
            {formatRa(object.position.ra)} {formatDec(object.position.dec)}
          </span>
        )}
        {object.position && " · "}
        {count(object.sources.length, "catalog")} · {count(object.identifiers.length, "identifier")}{" "}
        · {count(object.measurements.length, "measurement")}
        {planets > 0 && <> · {count(planets, "planet")}</>}
      </>
    ),
    origin,
    calls,
  };
  const panel = (inline: boolean) => (
    <ViewportPanel
      to="/apps/lookup"
      q={q}
      pending={pending}
      placeholder="A name, designation or Gaia source id"
      searchLabel="Object name or identifier"
      submitLabel="Look up"
      header={header}
      examples={examples}
      inline={inline}
    />
  );

  const details = (
    <>
      <ResolutionNote resolution={body.metadata.resolution} catalogs={catalogs} />

      <Card className="gap-5 px-5 py-5 sm:px-6">
        <p className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <span className="text-muted-foreground/80">Object id</span>
          <span className="truncate text-foreground/85">{object.id}</span>
          <CopyButton text={object.id} label="Copy object id" />
        </p>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <PositionBlock object={object} catalogs={catalogs} />
            <RadiusBlock object={object} catalogs={catalogs} />
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4 md:grid-cols-2">
            <Stat label="Catalogs" value={object.sources.length} />
            <Stat label="Identifiers" value={object.identifiers.length} />
            <Stat label="Measurements" value={object.measurements.length} />
            {planets > 0 ? (
              <Stat label="Planets" value={planets} />
            ) : (
              <Stat label="SIMBAD types" value={classifications} />
            )}
          </dl>
        </div>
      </Card>

      <Tabs defaultValue="measurements" className="gap-6">
        <TabsList
          variant="line"
          className="w-full justify-start overflow-x-auto border-b border-border/70 pb-px"
        >
          <Tab value="measurements" label="Measurements" count={object.measurements.length} />
          <Tab value="identifiers" label="Identifiers" count={object.identifiers.length} />
          <Tab
            value="relations"
            label="Relations"
            count={object.relations.length + hierarchyTotal}
          />
          <Tab value="classifications" label="Classifications" count={classifications} />
          <Tab value="sources" label="Sources" count={catalogs.length} />
        </TabsList>
        <TabsContent value="measurements">
          <MeasurementsPanel measurements={object.measurements} catalogs={catalogs} />
        </TabsContent>
        <TabsContent value="identifiers">
          <IdentifiersPanel identifiers={object.identifiers} catalogs={catalogs} />
        </TabsContent>
        <TabsContent value="relations">
          <RelationsPanel object={object} related={related} catalogs={catalogs} />
        </TabsContent>
        <TabsContent value="classifications">
          <ClassificationsPanel body={related.classifications} catalogs={catalogs} />
        </TabsContent>
        <TabsContent value="sources">
          <SourcesPanel sources={object.sources} catalogs={catalogs} />
        </TabsContent>
      </Tabs>
    </>
  );

  if (!portrait) {
    return (
      <PanelPage pending={pending} panel={panel(true)}>
        {details}
      </PanelPage>
    );
  }
  return (
    <AppPage>
      <Viewport
        pending={pending}
        panel={panel(false)}
        bottom={() => (
          <div className="pointer-events-auto w-[min(26rem,100%)] rounded-xl border border-border/60 bg-background/80 px-3.5 py-3 shadow-lg backdrop-blur-md">
            <PortraitCaption portrait={portrait} />
          </div>
        )}
      >
        <PortraitCanvas key={object.id} portrait={portrait} objectId={object.id} />
      </Viewport>
      <PageBody>{details}</PageBody>
    </AppPage>
  );
}

/** "1 catalog", "4 catalogs". */
function count(n: number, noun: string) {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}

function Tab({ value, label, count }: { value: string; label: string; count: number }) {
  return (
    <TabsTrigger value={value} className="flex-none px-3">
      {label}
      <span className="font-mono text-[11px] text-muted-foreground">
        {count.toLocaleString("en-US")}
      </span>
    </TabsTrigger>
  );
}

function PositionBlock({ object, catalogs }: { object: ObjectData; catalogs: CatalogInfo[] }) {
  const position = object.position;
  if (!position) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Position</span>
        <span className="text-sm text-muted-foreground">
          No catalog gives this object a position.
        </span>
      </div>
    );
  }
  const frame = [position.frame, position.epoch !== null && `epoch J${position.epoch}`]
    .filter(Boolean)
    .join(", ");
  const ellipse = position.uncertainty;

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Position{frame && ` (${frame})`}
        <Hint label="About the position">
          As published, with no proper motion applied. The sexagesimal form is converted from the
          decimal degrees below it, which are the published values.
        </Hint>
      </span>
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-lg tabular-nums">
        <span>
          <span className="mr-2 text-xs text-muted-foreground">RA</span>
          {formatRa(position.ra)}
        </span>
        <span>
          <span className="mr-2 text-xs text-muted-foreground">Dec</span>
          {formatDec(position.dec)}
        </span>
      </div>
      <p className="font-mono text-xs break-all text-muted-foreground">
        {position.ra}°, {position.dec}°
      </p>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {position.source && <SourceLabel source={position.source} catalogs={catalogs} />}
        {ellipse && (
          <span className="font-mono">
            ± {ellipse.major ?? "?"} × {ellipse.minor ?? "?"} {ellipse.unit}
            {ellipse.angle_deg !== null && `, PA ${ellipse.angle_deg}°`}
          </span>
        )}
        {position.quality && <span>Quality {position.quality}</span>}
        {position.reference && <ReferenceLink reference={position.reference} />}
      </p>
    </div>
  );
}
