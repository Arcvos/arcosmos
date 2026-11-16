import type { CatalogInfo, Resolution } from "api/rpc";
import { ApiCallsSheet, pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { CopyButton } from "#/components/apps/CopyButton";
import { Card } from "#/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { HIERARCHY_PAGE } from "#/server/objects";
import { ClassificationsPanel } from "./ClassificationsPanel";
import { IdentifiersPanel } from "./IdentifiersPanel";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { RelationsPanel } from "./RelationsPanel";
import { SourcesPanel } from "./SourcesPanel";
import { catalogShortName, formatConfidence, formatDec, formatRa, nameMatchLabel } from "./format";
import { Hint, ObjectLink, ReferenceLink, SourceLabel, TypeBadge } from "./parts";
import type { ObjectBody, ObjectData, Related } from "./types";

/** A resolved object: how the query was resolved, an overview, and a tab per facet. */
export function ObjectView({
  query,
  origin,
  body,
  related,
}: {
  query: string;
  origin: string;
  body: ObjectBody;
  related: Related;
}) {
  const object = body.data;
  const catalogs = body.metadata.catalogs;
  const planets = object.relations.filter((r) => r.relation === "orbited_by").length;
  const hierarchyTotal = [related.parents, related.members].reduce(
    (sum, b) => sum + ("data" in b ? b.metadata.page.total : 0),
    0,
  );
  const classifications =
    "data" in related.classifications ? related.classifications.data.length : 0;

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

  return (
    <div className="flex flex-col gap-6">
      <ResolutionNote resolution={body.metadata.resolution} catalogs={catalogs} />

      <Card className="gap-6 px-5 py-5 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={object.object_type} />
              {object.object_type_source && (
                <span className="text-xs text-muted-foreground">
                  type from {catalogShortName(object.object_type_source.catalog, catalogs)}
                </span>
              )}
            </div>
            <h2 className="font-display text-[clamp(1.75rem,4vw,2.75rem)] leading-none font-black font-stretch-125% wrap-break-word">
              {object.canonical_name}
            </h2>
            <p className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
              <span className="truncate">{object.id}</span>
              <CopyButton text={object.id} label="Copy object id" />
            </p>
          </div>
          <div className="shrink-0">
            <ApiCallsSheet origin={origin} calls={calls} />
          </div>
        </div>

        <div className="grid gap-6 border-t border-border/70 pt-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <PositionBlock object={object} catalogs={catalogs} />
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
    </div>
  );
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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-display text-2xl leading-none font-black font-stretch-125%">
        {value.toLocaleString("en-US")}
      </dd>
    </div>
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

/** How the query became this object, and what else it could have named. */
function ResolutionNote({
  resolution,
  catalogs,
}: {
  resolution: Resolution;
  catalogs: CatalogInfo[];
}) {
  if (resolution.method === "object_id") {
    return (
      <p className="text-sm text-muted-foreground">
        Looked up by its Arcosmos object id
        {resolution.merged_from && (
          <>
            , which was merged from{" "}
            <code className="font-mono text-xs">{resolution.merged_from}</code>
          </>
        )}
        .
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
      <p>
        <span className="text-foreground">“{resolution.query}”</span> matched{" "}
        <code className="rounded bg-secondary/60 px-1.5 py-0.5 font-mono text-[13px] text-foreground">
          {resolution.matched_identifier}
        </code>
        , {nameMatchLabel(resolution.match)}, as{" "}
        {catalogShortName(resolution.source_catalog, catalogs)} lists it. Confidence{" "}
        {formatConfidence(resolution.confidence)}.
      </p>
      {resolution.other_candidates.length > 0 && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span>It could also name</span>
          {resolution.other_candidates.map((c, i) => (
            <span key={c.id}>
              <ObjectLink object={c} />
              <span className="ml-1 text-xs">
                ({c.object_type?.replaceAll("_", " ") ?? "unclassified"})
              </span>
              {i < resolution.other_candidates.length - 1 && ","}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
