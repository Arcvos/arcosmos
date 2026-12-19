import { useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import type { CatalogInfo } from "api/rpc";
import { listHierarchy } from "#/server/objects";
import { CHIP } from "#/components/ui/looks";
import { Card } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { formatConfidence, methodLabel } from "#/components/apps/format";
import {
  Hint,
  ObjectLink,
  PanelHeading,
  PanelNote,
  ReferenceLink,
  SourceLabel,
  TypeBadge,
} from "#/components/apps/parts";
import { Message } from "#/components/ui/message";
import type {
  HierarchyBody,
  HierarchyDirection,
  HierarchyLink,
  ObjectData,
  Related,
} from "./types";

type Relation = ObjectData["relations"][number];

export function RelationsPanel({
  object,
  related,
  catalogs,
}: {
  object: ObjectData;
  related: Related;
  catalogs: CatalogInfo[];
}) {
  const orbits = object.relations.filter((r) => r.relation === "orbits");
  const orbitedBy = object.relations.filter((r) => r.relation === "orbited_by");
  const hierarchyEmpty = [related.parents, related.members].every(
    (body) => "data" in body && body.data.length === 0,
  );

  if (orbits.length === 0 && orbitedBy.length === 0 && hierarchyEmpty) {
    return (
      <PanelNote>
        No catalog links this object to another: it orbits nothing the catalogs list, and SIMBAD
        places it in no system, cluster or group.
      </PanelNote>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {orbits.length > 0 && <RelationList title="Orbits" relations={orbits} catalogs={catalogs} />}
      {orbitedBy.length > 0 && (
        <RelationList title="Orbited by" relations={orbitedBy} catalogs={catalogs} />
      )}
      {/* Keyed by object, so paging state starts over on each object. */}
      <HierarchySection
        key={`parents-${object.id}`}
        objectId={object.id}
        direction="parents"
        initial={related.parents}
        catalogs={catalogs}
      />
      <HierarchySection
        key={`members-${object.id}`}
        objectId={object.id}
        direction="members"
        initial={related.members}
        catalogs={catalogs}
      />
    </div>
  );
}

function RelationList({
  title,
  relations,
  catalogs,
}: {
  title: string;
  relations: Relation[];
  catalogs: CatalogInfo[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <PanelHeading count={relations.length}>{title}</PanelHeading>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {relations.map((r) => (
          <li key={r.object.id}>
            <Card size="sm" className="h-full">
              <div className="flex items-start justify-between gap-2">
                <ObjectLink object={r.object} className="text-md" />
                <TypeBadge type={r.object.object_type} />
              </div>
              <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
                <SourceLabel source={r.source} catalogs={catalogs} />
                <span>·</span>
                <span>{methodLabel(r.method)}</span>
                <span>·</span>
                <span>{formatConfidence(r.confidence)}</span>
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

const HIERARCHY_COPY: Record<HierarchyDirection, { title: string; hint: string }> = {
  parents: {
    title: "Belongs to",
    hint: "The systems, clusters and groups SIMBAD places this object in.",
  },
  members: {
    title: "Contains",
    hint: "The objects SIMBAD places inside this one: a system's components, a cluster's stars, a group's galaxies. Each row is one published link, so an object several papers place here appears once per paper.",
  },
};

/** One direction of SIMBAD's hierarchy, a page at a time, read with the API's cursors. */
function HierarchySection({
  objectId,
  direction,
  initial,
  catalogs,
}: {
  objectId: string;
  direction: HierarchyDirection;
  initial: Related["members"];
  catalogs: CatalogInfo[];
}) {
  const [links, setLinks] = useState<HierarchyLink[]>("data" in initial ? initial.data : []);
  const [page, setPage] = useState<HierarchyBody["metadata"]["page"] | null>(
    "data" in initial ? initial.metadata.page : null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = HIERARCHY_COPY[direction];

  if ("error" in initial) {
    return (
      <section className="flex flex-col gap-3">
        <PanelHeading>{copy.title}</PanelHeading>
        <Message tone="error" title="SIMBAD's hierarchy couldn't be read">
          <p>{initial.error.message}</p>
        </Message>
      </section>
    );
  }
  if (links.length === 0) return null;

  async function loadMore() {
    if (!page?.next_cursor) return;
    setLoading(true);
    setError(null);
    try {
      const body = await listHierarchy({
        data: { id: objectId, direction, cursor: page.next_cursor },
      });
      if ("error" in body) {
        setError(body.error.message);
      } else {
        setLinks((current) => [...current, ...body.data]);
        setPage(body.metadata.page);
      }
    } catch {
      setError("The API couldn't be reached. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <PanelHeading count={page?.total}>{copy.title}</PanelHeading>
        <Hint label={`About ${copy.title}`}>{copy.hint}</Hint>
      </div>
      <Card flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Object</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Membership</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {links.map((link, i) => (
              <TableRow key={i}>
                <TableCell>
                  <ObjectLink object={link.object} />
                </TableCell>
                <TableCell>
                  <TypeBadge type={link.object.object_type} />
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {link.membership === null ? (
                    <span className="font-sans text-xs text-muted-foreground">Not given</span>
                  ) : (
                    `${link.membership}%`
                  )}
                </TableCell>
                <TableCell>
                  <ReferenceLink reference={link.reference} />
                </TableCell>
                <TableCell>
                  <SourceLabel source={link.source} catalogs={catalogs} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {page && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>
            Showing {links.length.toLocaleString("en-US")} of {page.total.toLocaleString("en-US")}{" "}
            links
          </span>
          {page.next_cursor && (
            <button type="button" onClick={loadMore} disabled={loading} className={CHIP}>
              {loading && <LoaderCircleIcon className="animate-spin" />}
              Load more
            </button>
          )}
          {error && <span className="text-destructive">{error}</span>}
        </div>
      )}
    </section>
  );
}
