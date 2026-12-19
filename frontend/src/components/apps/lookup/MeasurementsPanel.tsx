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
          <Card flush>
            <Table className="table-fixed min-w-180">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[22%]" />
                <col className="w-[22%]" />
                <col className="w-[19%]" />
                <col className="w-[18%]" />
              </colgroup>
              <TableHeader>
                <TableRow>
                  <TableHead>Quantity</TableHead>
                  <TableHead>Value</TableHead>
                  <TableHead>Uncertainty</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Reference</TableHead>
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
    <tbody className="border-b last:border-0">
      {rows.measurements.map((m, i) => (
        // TableCell centers its content; these rows align to the top, so each value lines
        // up with its source and reference however the cells wrap.
        <TableRow key={i} className="border-0">
          {i === 0 && (
            <TableCell rowSpan={rows.measurements.length} className="align-top">
              <span className="flex items-center gap-1.5 font-semibold whitespace-normal">
                {info.label}
                {info.hint && <Hint label={`About ${info.label}`}>{info.hint}</Hint>}
              </span>
            </TableCell>
          )}
          {/* First in its row from the second on, but never the table's first column. */}
          <TableCell className="align-top whitespace-normal first:pl-3">
            <ValueCell measurement={m} />
          </TableCell>
          <TableCell className="align-top whitespace-normal">
            <UncertaintyCell measurement={m} />
          </TableCell>
          <TableCell className="align-top whitespace-normal">
            <SourceLabel source={m.source} catalogs={catalogs} />
          </TableCell>
          <TableCell className="align-top whitespace-normal">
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
      <span className="font-mono text-xs wrap-break-word tabular-nums">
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
      {m.note && <span className="text-xs text-muted-foreground italic">{m.note}</span>}
    </span>
  );
}

function UncertaintyCell({ measurement: m }: { measurement: Measurement }) {
  const text = formatUncertainty(m.uncertainty);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {text ? (
        <span className="font-mono text-xs wrap-break-word text-foreground/85 tabular-nums">
          {text}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">None published</span>
      )}
      {m.quality && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge tabIndex={0} className="cursor-help font-mono">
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
