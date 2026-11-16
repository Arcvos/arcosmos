import { ArrowUpRightIcon } from "lucide-react";
import type { CatalogInfo } from "api/rpc";
import { CopyButton } from "#/components/apps/CopyButton";
import { Badge } from "#/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { catalogShortName, formatConfidence, methodLabel } from "#/components/apps/format";
import { PanelHeading, PanelNote } from "#/components/apps/parts";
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
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4 text-muted-foreground">Catalog</TableHead>
                  <TableHead className="text-muted-foreground">Release</TableHead>
                  <TableHead className="text-muted-foreground">Record</TableHead>
                  <TableHead className="text-muted-foreground">Matched by</TableHead>
                  <TableHead className="pr-4 text-muted-foreground">Confidence</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map((s) => (
                  <TableRow key={`${s.catalog}:${s.record}`}>
                    <TableCell className="px-4 font-medium">
                      {catalogShortName(s.catalog, catalogs)}
                    </TableCell>
                    <TableCell className="font-mono text-[13px] text-muted-foreground">
                      {s.release ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-[13px]">{s.record}</TableCell>
                    <TableCell>{methodLabel(s.match.method)}</TableCell>
                    <TableCell className="pr-4 font-mono text-[13px]">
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

function CatalogCard({ catalog }: { catalog: CatalogInfo }) {
  return (
    <Card className="w-full gap-3">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {catalog.name}
          {catalog.release && (
            <Badge variant="secondary" className="font-mono text-[11px]">
              {catalog.release}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>{catalog.provider}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {catalog.license && (
          <p className="text-[13px]">
            <span className="text-muted-foreground">License </span>
            {catalog.license}
          </p>
        )}
        {catalog.citation && (
          <div className="flex items-start gap-2 rounded-lg border border-border bg-background/40 p-3">
            <p className="flex-1 text-[13px] leading-relaxed text-foreground/85">
              {catalog.citation}
            </p>
            <CopyButton text={catalog.citation} label="Copy citation" />
          </div>
        )}
        {catalog.homepage_url && (
          <a
            href={catalog.homepage_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-fit items-center gap-1 text-[13px] text-nebula-soft underline-offset-3 hover:text-foreground hover:underline"
          >
            Catalog homepage
            <ArrowUpRightIcon className="size-3" />
          </a>
        )}
      </CardContent>
    </Card>
  );
}
