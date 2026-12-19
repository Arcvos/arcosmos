import type { CatalogInfo } from "api/rpc";
import { Card } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { catalogShortName, formatConfidence, methodLabel } from "#/components/apps/format";
import { CatalogCard, PanelHeading, PanelNote } from "#/components/apps/parts";
import type { ObjectData } from "./types";

export function SourcesPanel({
  sources,
  catalogs,
}: {
  sources: ObjectData["sources"];
  catalogs: CatalogInfo[];
}) {
  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <PanelHeading count={sources.length}>Matched catalog records</PanelHeading>
        <PanelNote>
          The rows in each catalog that Arcosmos identified as this object, and how. Every value on
          this page is read from one of them, in the release shown.
        </PanelNote>
        {sources.length > 0 && (
          <Card flush>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Catalog</TableHead>
                  <TableHead>Release</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Matched by</TableHead>
                  <TableHead>Confidence</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map((s) => (
                  <TableRow key={`${s.catalog}:${s.record}`}>
                    <TableCell className="font-semibold">
                      {catalogShortName(s.catalog, catalogs)}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {s.release ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{s.record}</TableCell>
                    <TableCell>{methodLabel(s.match.method)}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {formatConfidence(s.match.confidence)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <PanelHeading count={catalogs.length}>Catalogs and how to cite them</PanelHeading>
        <PanelNote>
          Every catalog this object's data draws on, with the release read and its terms. The API
          returns these with every response, so attribution travels with the data.
        </PanelNote>
        <ul className="grid gap-3 lg:grid-cols-2">
          {catalogs.map((catalog) => (
            <li key={catalog.id} className="flex">
              <CatalogCard catalog={catalog} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
