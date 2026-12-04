import type { CatalogInfo, Measurement } from "api/rpc";
import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import {
  GROUP_NOTES,
  QUANTITY_GROUPS,
  formatMeasurement,
  formatUncertainty,
  quantityInfo,
  quantityRank,
  type QuantityGroup,
} from "#/components/apps/format";
import { Hint, PanelHeading, PanelNote, ReferenceLink, SourceLabel } from "#/components/apps/parts";

/** Measurements of one quantity, from every catalog that publishes it. */
interface QuantityRows {
  quantity: string;
  measurements: Measurement[];
}

/** The measurements by group, then quantity, keeping the API's order within a quantity. */
function groupMeasurements(measurements: Measurement[]) {
  const byQuantity = new Map<string, Measurement[]>();
  for (const m of measurements) {
    const rows = byQuantity.get(m.quantity);
    if (rows) rows.push(m);
    else byQuantity.set(m.quantity, [m]);
  }
  const groups = new Map<QuantityGroup, QuantityRows[]>();
  for (const [quantity, rows] of byQuantity) {
    const { group } = quantityInfo(quantity);
    const list = groups.get(group) ?? [];
    list.push({ quantity, measurements: rows });
    groups.set(group, list);
  }
  return QUANTITY_GROUPS.flatMap((group) => {
    const quantities = groups.get(group);
    if (!quantities) return [];
    quantities.sort(
      (a, b) =>
        quantityRank(a.quantity) - quantityRank(b.quantity) || a.quantity.localeCompare(b.quantity),
    );
    return [{ group, quantities }];
  });
}

export function MeasurementsPanel({
  measurements,
  catalogs,
}: {
  measurements: Measurement[];
  catalogs: CatalogInfo[];
}) {
  if (measurements.length === 0) {
    return (
      <PanelNote>None of the hosted catalogs publishes a measurement for this object.</PanelNote>
    );
  }
  const groups = groupMeasurements(measurements);

  return (
    <div className="flex flex-col gap-8">
      <PanelNote>
        Each row is one catalog's value, exactly as published, with its own uncertainty and
        reference. When catalogs disagree, both values are listed. Arcosmos never averages or
        converts them.
      </PanelNote>

      {groups.map(({ group, quantities }) => (
        <section key={group} className="flex flex-col gap-3">
          <PanelHeading>{group}</PanelHeading>
          {GROUP_NOTES[group] && <PanelNote>{GROUP_NOTES[group]}</PanelNote>}
          <Card className="py-0">
            <Table className="table-fixed min-w-180">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[22%]" />
                <col className="w-[22%]" />
                <col className="w-[19%]" />
                <col className="w-[18%]" />
              </colgroup>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="px-4 text-muted-foreground">Quantity</TableHead>
                  <TableHead className="text-muted-foreground">Value</TableHead>
                  <TableHead className="text-muted-foreground">Uncertainty</TableHead>
                  <TableHead className="text-muted-foreground">Source</TableHead>
                  <TableHead className="pr-4 text-muted-foreground">Reference</TableHead>
                </TableRow>
              </TableHeader>
              {quantities.map((rows) => (
                <QuantityBody key={rows.quantity} rows={rows} catalogs={catalogs} />
              ))}
            </Table>
          </Card>
        </section>
      ))}
    </div>
  );
}

/** One quantity's rows, one per catalog value, as their own table body. */
function QuantityBody({ rows, catalogs }: { rows: QuantityRows; catalogs: CatalogInfo[] }) {
  const info = quantityInfo(rows.quantity);
  return (
    <tbody className="border-b border-border/70 last:border-0">
      {rows.measurements.map((m, i) => (
        // TableCell centers its content; these rows align to the top, so each value lines
        // up with its source and reference however the cells wrap.
        <TableRow key={i} className="border-0 hover:bg-muted/30">
          {i === 0 && (
            <TableCell rowSpan={rows.measurements.length} className="px-4 py-3 align-top">
              <span className="flex items-center gap-1.5 font-medium whitespace-normal">
                {info.label}
                {info.hint && <Hint label={`About ${info.label}`}>{info.hint}</Hint>}
              </span>
            </TableCell>
          )}
          <TableCell className="py-3 align-top whitespace-normal">
            <ValueCell measurement={m} />
          </TableCell>
          <TableCell className="py-3 align-top whitespace-normal">
            <UncertaintyCell measurement={m} />
          </TableCell>
          <TableCell className="py-3 align-top whitespace-normal">
            <SourceLabel source={m.source} catalogs={catalogs} />
          </TableCell>
          <TableCell className="py-3 pr-4 align-top whitespace-normal">
            <ReferenceLink reference={m.reference} />
          </TableCell>
        </TableRow>
      ))}
    </tbody>
  );
}

function ValueCell({ measurement: m }: { measurement: Measurement }) {
  const text = formatMeasurement(m);
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-mono text-[13px] wrap-break-word tabular-nums">
        {m.limit ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                tabIndex={0}
                className="cursor-help underline decoration-dotted underline-offset-4"
              >
                {text}
              </span>
            </TooltipTrigger>
            <TooltipContent>
              An {m.limit} limit: the catalog publishes a bound, not a measurement.
            </TooltipContent>
          </Tooltip>
        ) : (
          text
        )}
      </span>
      {m.basis && <span className="text-xs text-muted-foreground">{m.basis}</span>}
      {m.note && <span className="text-xs text-muted-foreground/80 italic">{m.note}</span>}
    </span>
  );
}

function UncertaintyCell({ measurement: m }: { measurement: Measurement }) {
  const text = formatUncertainty(m.uncertainty);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {text ? (
        <span className="font-mono text-[13px] wrap-break-word text-foreground/80 tabular-nums">
          {text}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground/70">None published</span>
      )}
      {m.quality && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge
              variant="secondary"
              tabIndex={0}
              className="h-4 cursor-help px-1.5 font-mono text-[10px]"
            >
              {m.quality}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            The catalog's quality grade for this value. SIMBAD's run from A (best) to E (worst).
          </TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
