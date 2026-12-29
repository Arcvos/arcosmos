import { useMemo } from "react";
import type { CatalogInfo } from "api/rpc";
import { pathSegment, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { CopyButton } from "#/components/apps/CopyButton";
import { withoutArticle } from "#/components/apps/head-text";
import { distanceFigure, distanceFromSun } from "#/components/apps/pick/starInfo";
import { kindOf } from "#/components/apps/pick/values";
import { PortraitBasis, PortraitCanvas } from "#/components/apps/portrait/ObjectPortrait";
import { EstimateBadge } from "#/components/apps/portrait/EstimateBadge";
import { portraitWithEstimate } from "#/components/apps/portrait/estimate";
import { isSun, isWhiteDwarf } from "#/components/apps/portrait/portrait";
import type { Example } from "#/components/apps/SearchForm";
import { AppPage, PageBody, PanelPage, Viewport } from "#/components/apps/viewport/Viewport";
import { CardPart } from "#/components/apps/viewport/card";
import { Sourced } from "#/components/ui/facts";
import {
  ViewportPanel,
  type HelpItem,
  type PanelHeader,
} from "#/components/apps/viewport/ViewportPanel";
import { Card } from "#/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { HIERARCHY_PAGE, NEARBY_QUERY } from "#/server/objects";
import { catalogShortName, formatDec, formatRa } from "#/components/apps/format";
import { Hint, ReferenceLink, ResolutionNote, SourceLabel, Stat } from "#/components/apps/parts";
import { ClassificationsPanel } from "./ClassificationsPanel";
import { keyFacts } from "./facts";
import { IdentifiersPanel } from "./IdentifiersPanel";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { hasNearbyStars, NearbyStars } from "./NearbyStars";
import { CompareLink, ObjectActions } from "./ObjectActions";
import { RadiusBlock } from "./RadiusBlock";
import { RelationsPanel } from "./RelationsPanel";
import { SourcesPanel } from "./SourcesPanel";
import { otherDistancePc, starRadius } from "#/components/apps/sizes/radius";
import { derivedDistanceNote, otherDistanceSentence, summaryOf } from "./summary";
import type { ObjectBody, ObjectData, Related } from "./types";

/**
 * A resolved object. With a portrait (stars, brown dwarfs, neutron stars, black holes) it
 * fills a Viewport, the panel over it; without one the panel heads the page. Below come how
 * the query was resolved, an overview, the stars nearest a nearby star, and a tab per facet.
 */
export function ObjectView({
  q,
  query,
  origin,
  body,
  related,
  objectKey = null,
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
  /** The object's key on its own page (lib/object-paths.ts), for links to its comparisons. */
  objectKey?: string | null;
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
  const { portrait, estimate } = useMemo(
    () =>
      portraitWithEstimate(object, classificationList ?? [], (id) =>
        catalogShortName(id, catalogs),
      ),
    [object, classificationList, catalogs],
  );
  const whiteDwarf = isWhiteDwarf(portrait);

  const summary = summaryOf({
    object,
    catalogs,
    portrait,
    estimate,
    classifications: classificationList ?? [],
    sun: isSun(object),
  });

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
  const { nearby } = related;
  if (nearby) {
    calls.push({
      label: "Nearest stars",
      path: `/objects/${object.id}/nearby?${new URLSearchParams(NEARBY_QUERY).toString().replaceAll("+", "%20")}`,
      body: nearby,
    });
  }
  // The Sources tab credits every catalog the page draws on, its nearest stars' too.
  const credited =
    nearby && "data" in nearby
      ? [
          ...catalogs,
          ...nearby.metadata.catalogs.filter((c) => !catalogs.some((own) => own.id === c.id)),
        ]
      : catalogs;

  const derivedDistance = object.derived.find((d) => d.quantity === "distance");
  const figure = distanceFigure({
    distance: distanceFromSun(
      derivedDistance,
      derivedDistanceNote(derivedDistance, catalogs) ?? "",
    ),
  });
  const typeSource = object.object_type_source
    ? `Type from ${catalogShortName(object.object_type_source.catalog, catalogs)}`
    : undefined;

  // The card gives the distance and the radius side by side.
  const radius = portrait ? starRadius(object, { sun: isSun(object), whiteDwarf }) : null;
  const other = radius?.kind === "published" ? otherDistancePc(object, radius.measurement) : null;

  const header: PanelHeader = {
    lead: "Object lookup",
    title: object.canonical_name,
    // A portrait says more than the type: "Red supergiant".
    kind: (
      <>
        <Sourced source={estimate ? undefined : typeSource}>
          {portrait ? withoutArticle(portrait.title) : kindOf(object.object_type)}
        </Sourced>
        {estimate && (
          <>
            {" "}
            <EstimateBadge estimate={estimate} />
          </>
        )}
        {object.position && (
          <span
            title="Right ascension and declination, as published"
            className="block tabular-nums max-md:hidden"
          >
            {formatRa(object.position.ra)} {formatDec(object.position.dec)}
          </span>
        )}
      </>
    ),
    figure,
    detail: figure ? `${figure.value} light-years` : undefined,
    actions: (
      <ObjectActions
        object={object}
        whiteDwarf={whiteDwarf}
        objectKey={objectKey}
        nearbyStars={hasNearbyStars(nearby)}
      />
    ),
    facts: keyFacts(object, catalogs, { whiteDwarf }),
    origin,
    calls,
  };
  const panel = (inline: boolean) => (
    <ViewportPanel
      to="/apps/lookup"
      q={q}
      pending={pending}
      placeholder="Name, designation or Gaia/HIP ID"
      searchLabel="Object name or identifier"
      submitLabel="Look up"
      header={header}
      notices={other === null ? [] : [{ tone: "info", text: otherDistanceSentence(other, "The") }]}
      examples={examples}
      inline={inline}
      help={portrait && portrait.kind !== "black_hole" ? portraitHelp : undefined}
    >
      {portrait && (
        <CardPart>
          <PortraitBasis portrait={portrait} />
        </CardPart>
      )}
    </ViewportPanel>
  );

  const details = (
    <>
      {summary.length > 0 && (
        <div className="flex max-w-[72ch] flex-col gap-2">
          <p className="text-base leading-relaxed text-foreground/85">{summary.join(" ")}</p>
          <CompareLink object={object} whiteDwarf={whiteDwarf} objectKey={objectKey} />
        </div>
      )}
      <ResolutionNote resolution={body.metadata.resolution} catalogs={catalogs} />

      <Card className="gap-5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Object id
          <span className="truncate font-mono text-foreground/85">{object.id}</span>
          <CopyButton text={object.id} label="Copy object id" />
        </p>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <PositionBlock object={object} catalogs={catalogs} />
            <RadiusBlock object={object} catalogs={catalogs} whiteDwarf={whiteDwarf} />
          </div>
          <dl className="grid grid-cols-2 content-start gap-x-6 gap-y-4 sm:grid-cols-4 md:grid-cols-2">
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

      {/* Keyed by object, so the rows loaded start over on each. */}
      {hasNearbyStars(nearby) && <NearbyStars key={object.id} object={object} nearby={nearby} />}

      <Tabs defaultValue="measurements">
        <TabsList>
          <TabsTrigger value="measurements" count={object.measurements.length}>
            Measurements
          </TabsTrigger>
          <TabsTrigger value="identifiers" count={object.identifiers.length}>
            Identifiers
          </TabsTrigger>
          <TabsTrigger value="relations" count={object.relations.length + hierarchyTotal}>
            Relations
          </TabsTrigger>
          <TabsTrigger value="classifications" count={classifications}>
            Classifications
          </TabsTrigger>
          <TabsTrigger value="sources" count={credited.length}>
            Sources
          </TabsTrigger>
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
          <SourcesPanel sources={object.sources} catalogs={credited} />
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
      <Viewport pending={pending} panel={panel(false)}>
        <PortraitCanvas key={object.id} portrait={portrait} objectId={object.id} />
      </Viewport>
      <PageBody>{details}</PageBody>
    </AppPage>
  );
}

/** The portrait's gesture, for the panel's ? popover. */
function portraitHelp(): HelpItem[] {
  return [{ keys: "Drag", does: "Spin the star around" }];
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
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-lg font-semibold tabular-nums">
        <span>
          <span className="mr-1.5 text-xs font-normal text-muted-foreground">RA</span>
          {formatRa(position.ra)}
        </span>
        <span>
          <span className="mr-1.5 text-xs font-normal text-muted-foreground">Dec</span>
          {formatDec(position.dec)}
        </span>
      </div>
      <p className="text-xs break-all text-muted-foreground tabular-nums">
        {position.ra}°, {position.dec}°
      </p>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {position.source && <SourceLabel source={position.source} catalogs={catalogs} />}
        {ellipse && (
          <span className="tabular-nums">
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
