import type { CatalogInfo } from "api/rpc";
import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { catalogShortName, objectTypeLabel, sentenceCase } from "#/components/apps/format";
import { PanelHeading, PanelNote, ReferenceLink, TypeBadge } from "#/components/apps/parts";
import { Message } from "#/components/ui/message";
import type { Classification, Related } from "./types";

export function ClassificationsPanel({
  body,
  catalogs,
}: {
  body: Related["classifications"];
  catalogs: CatalogInfo[];
}) {
  if ("error" in body) {
    return (
      <Message tone="error" title="The classifications couldn't be read">
        <p>{body.error.message}</p>
      </Message>
    );
  }

  const { canonical, simbad_main } = body.metadata.current_types;
  const main = simbad_main[0];
  // The catalogs this response cites aren't all in the object's list; read both.
  const allCatalogs = [...catalogs, ...body.metadata.catalogs];

  return (
    <div className="flex flex-col gap-6">
      <Card size="sm" className="flex-row flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Arcosmos type</span>
          <TypeBadge type={canonical.type} />
        </div>
        {main?.otype && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">SIMBAD main type</span>
            <code className="font-mono text-sm text-nebula-soft">{main.otype}</code>
            {main.definition && <span className="text-sm">{main.definition.description}</span>}
          </div>
        )}
        {canonical.source && (
          <span className="text-xs text-muted-foreground">
            Set by {catalogShortName(canonical.source.catalog, allCatalogs)}
            {canonical.source.catalog === "simbad" && ", from its main type"}
          </span>
        )}
      </Card>

      {body.data.length === 0 ? (
        <PanelNote>SIMBAD assigns this object no types.</PanelNote>
      ) : (
        <section className="flex flex-col gap-3">
          <PanelHeading count={body.data.length}>Every type SIMBAD assigns</PanelHeading>
          <PanelNote>
            Each row is one type from one origin: an identifier it came with, a paper, or SIMBAD's
            basic data. An object is often classified many ways at once.
          </PanelNote>
          <Card flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Place in SIMBAD's hierarchy</TableHead>
                  <TableHead>Arcosmos type</TableHead>
                  <TableHead>Origin</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {body.data.map((c, i) => (
                  <ClassificationRow key={i} classification={c} />
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      )}
    </div>
  );
}

function ClassificationRow({ classification: c }: { classification: Classification }) {
  const definition = c.definition;
  return (
    <TableRow className="align-top">
      <TableCell className="whitespace-normal">
        <div className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <code className="font-mono text-xs text-nebula-soft">{c.otype}</code>
            {c.main && <Badge>Main</Badge>}
            {definition?.candidate && (
              <Badge variant="outline" className="text-muted-foreground">
                Candidate
              </Badge>
            )}
          </span>
          <span className="text-sm">{definition?.description ?? "Not in SIMBAD's vocabulary"}</span>
        </div>
      </TableCell>
      <TableCell className="font-mono text-xs whitespace-normal text-muted-foreground">
        {definition && definition.path.length > 0 ? definition.path.join(" › ") : "—"}
      </TableCell>
      <TableCell>
        {definition?.canonical_type ? (
          <span className="text-sm">
            {sentenceCase(objectTypeLabel(definition.canonical_type))}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">None</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal">
        <Origin origin={c.origin} />
      </TableCell>
    </TableRow>
  );
}

function Origin({ origin }: { origin: Classification["origin"] }) {
  switch (origin.kind) {
    case "identifier":
      return (
        <span className="flex flex-col gap-0.5 text-sm">
          <span>
            <span className="text-muted-foreground">With </span>
            <span className="font-mono text-xs">{origin.identifier?.identifier}</span>
          </span>
          {origin.reference && <ReferenceLink reference={origin.reference} />}
        </span>
      );
    case "reference":
      return <ReferenceLink reference={origin.reference} />;
    case "basic_data":
      return <span className="text-sm text-muted-foreground">SIMBAD's basic data</span>;
    case "unstated":
      return <span className="text-sm text-muted-foreground">Not stated</span>;
    case "other":
      return (
        <span className="flex flex-col gap-0.5">
          <span className="font-mono text-xs text-muted-foreground">{origin.published}</span>
          {origin.reference && <ReferenceLink reference={origin.reference} />}
        </span>
      );
  }
}
