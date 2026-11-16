import { useState } from "react";
import type { CatalogInfo, Measurement, Uncertainty } from "api/rpc";
import { CircleAlertIcon } from "lucide-react";
import { cn } from "cn";
import {
  formatMeasurement,
  formatUncertainty,
  formatUnit,
  formatValue,
  quantityInfo,
  quantityRank,
} from "#/components/apps/format";
import { ObjectLink, PanelNote, ReferenceLink } from "#/components/apps/parts";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { niceTicks, roundLabel } from "./orbits";
import type { ObjectSummary, Solution, SolutionsEntry } from "./types";

/** A planet or host star whose parameter sets can be compared. */
export interface Body {
  object: ObjectSummary;
  kind: "planet" | "star";
  entry: SolutionsEntry | undefined;
}

/** Which quantity the chart opens on: the first of these with two or more values. */
const PREFERRED: Record<Body["kind"], string[]> = {
  planet: [
    "radius",
    "mass",
    "minimum_mass",
    "equilibrium_temperature",
    "insolation_flux",
    "eccentricity",
    "semi_major_axis",
    "inclination",
    "orbital_period",
  ],
  star: [
    "effective_temperature",
    "mass",
    "radius",
    "metallicity",
    "age",
    "log_surface_gravity",
    "log_luminosity",
    "distance",
    "radial_velocity",
  ],
};

/**
 * Every published parameter set for one planet or host star, from GET
 * /objects/{id}/solutions: a chart comparing one quantity across papers, then every set in
 * full.
 */
export function SolutionsPanel({
  bodies,
  selectedId,
  onSelect,
  catalogs,
}: {
  bodies: Body[];
  selectedId: string;
  onSelect: (id: string) => void;
  catalogs: CatalogInfo[];
}) {
  const body = bodies.find((b) => b.object.id === selectedId) ?? bodies[0];
  const release = catalogs.find((c) => c.id === "nasa-exoplanet-archive");

  return (
    <div className="flex flex-col gap-5">
      <PanelNote>
        The NASA Exoplanet Archive keeps one parameter set per paper. The table above shows its
        composite values, each picked from one paper; here are all of them side by side. The archive
        marks one set per planet as its default. Nothing is averaged.
        {release?.release && (
          <>
            {" "}
            Release <span className="font-mono">{release.release}</span>.
          </>
        )}
      </PanelNote>

      <div role="group" aria-label="Planet or star to compare" className="flex flex-wrap gap-2">
        {bodies.map((b) => {
          const count = b.entry && "data" in b.entry.body ? b.entry.body.data.length : 0;
          const selected = b.object.id === body.object.id;
          return (
            <Button
              key={b.object.id}
              variant={selected ? "secondary" : "outline"}
              size="sm"
              aria-pressed={selected}
              onClick={() => onSelect(b.object.id)}
              className={cn(selected && "ring-1 ring-nebula/60")}
            >
              {b.kind === "planet" ? b.object.canonical_name : `${b.object.canonical_name} (star)`}
              <span className="font-mono text-[11px] text-muted-foreground">{count}</span>
            </Button>
          );
        })}
      </div>

      <BodySolutions key={body.object.id} body={body} />
    </div>
  );
}

function BodySolutions({ body }: { body: Body }) {
  const entry = body.entry;
  if (!entry) return null;
  if ("error" in entry.body) {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>The API couldn't list {body.object.canonical_name}'s parameter sets</AlertTitle>
        <AlertDescription>{entry.body.error.message}</AlertDescription>
      </Alert>
    );
  }
  // Only this body's own sets: a host star's response can't hold a planet's, but the
  // archive names sets by its own spelling, so nothing is filtered by name.
  const sets = entry.body.data.filter((s) => s.kind === body.kind);
  if (sets.length === 0) {
    return (
      <PanelNote>The archive lists no parameter sets for {body.object.canonical_name}.</PanelNote>
    );
  }
  return <Comparison body={body} sets={sets} />;
}

/** The numeric quantities the sets publish, each with how many sets give it. */
function numericQuantities(sets: Solution[]) {
  const counts = new Map<string, number>();
  for (const s of sets) {
    for (const m of s.measurements) {
      if (typeof m.value === "number") counts.set(m.quantity, (counts.get(m.quantity) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([quantity, count]) => ({ quantity, count }))
    .sort((a, b) => quantityRank(a.quantity) - quantityRank(b.quantity));
}

function Comparison({ body, sets }: { body: Body; sets: Solution[] }) {
  const quantities = numericQuantities(sets);
  const preferred = PREFERRED[body.kind];
  const initial =
    preferred.find((q) => quantities.some((x) => x.quantity === q && x.count >= 2)) ??
    quantities[0]?.quantity;
  const [quantity, setQuantity] = useState(initial);
  const papers = new Set(sets.map((s) => s.reference?.bibcode ?? s.reference?.label)).size;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg font-medium">
          <ObjectLink object={body.object} />
        </h3>
        <p className="text-sm text-muted-foreground">
          {sets.length} parameter {sets.length === 1 ? "set" : "sets"} from {papers}{" "}
          {papers === 1 ? "paper" : "papers"}
        </p>
      </div>

      {quantity && (
        <Card className="gap-4 px-4 py-4 sm:px-5">
          <div role="group" aria-label="Quantity to compare" className="flex flex-wrap gap-1.5">
            {quantities.map((q) => (
              <Button
                key={q.quantity}
                variant={q.quantity === quantity ? "secondary" : "ghost"}
                size="xs"
                aria-pressed={q.quantity === quantity}
                onClick={() => setQuantity(q.quantity)}
                className="px-2"
              >
                {quantityInfo(q.quantity).label}
                <span className="font-mono text-[10px] text-muted-foreground">{q.count}</span>
              </Button>
            ))}
          </div>
          <ForestPlot sets={sets} quantity={quantity} />
        </Card>
      )}

      <SetsTable sets={sets} quantities={quantities.map((q) => q.quantity)} />
    </div>
  );
}

/** The interval an uncertainty spans around a value, where it gives one. */
function interval(value: number, u: Uncertainty | null): [number, number] {
  if (!u) return [value, value];
  switch (u.kind) {
    case "symmetric":
      return [value - u.value, value + u.value];
    case "asymmetric":
      // Published as an upper error (>= 0) and a lower error (<= 0).
      return [value - Math.abs(u.minus ?? 0), value + Math.abs(u.plus ?? 0)];
    case "percentiles":
      return [u.p16 ?? value, u.p84 ?? value];
    case "error_ellipse":
      return [value, value];
  }
}

interface Row {
  set: Solution;
  m: Measurement & { value: number };
  lo: number;
  hi: number;
}

/**
 * One quantity from every set that publishes it: a dot at each paper's value with a bar
 * across its uncertainty, on one shared axis. The archive's default set is highlighted.
 */
function ForestPlot({ sets, quantity }: { sets: Solution[]; quantity: string }) {
  const rows: Row[] = sets.flatMap((set) => {
    const m = set.measurements.find(
      (x): x is Measurement & { value: number } =>
        x.quantity === quantity && typeof x.value === "number",
    );
    if (!m) return [];
    const [lo, hi] = interval(m.value, m.uncertainty);
    return [{ set, m, lo, hi }];
  });
  if (rows.length === 0) return null;

  let min = Math.min(...rows.map((r) => r.lo));
  let max = Math.max(...rows.map((r) => r.hi));
  const span = max - min;
  const pad = span > 0 ? span * 0.08 : Math.abs(min) * 0.05 || 1;
  min -= pad;
  max += pad;
  const { ticks, decimals } = niceTicks(min, max, 5);
  const at = (x: number) => `${((x - min) / (max - min)) * 100}%`;

  const info = quantityInfo(quantity);
  const unit = formatUnit(rows[0].m.unit)?.text;
  const missing = sets.length - rows.length;

  return (
    <figure aria-label={`${info.label} from each paper`} className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,11rem)]">
        {rows.map((row, i) => (
          <PlotRow key={i} row={row} at={at} ticks={ticks} />
        ))}
        <div className="col-span-full grid grid-cols-subgrid">
          <div className="hidden sm:block" />
          <div className="relative col-start-2 h-7">
            {ticks.map((t) => (
              <span
                key={t}
                style={{ left: at(t) }}
                className="absolute top-1.5 -translate-x-1/2 font-mono text-[11px] text-muted-foreground tabular-nums"
              >
                {roundLabel(t, decimals)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground sm:pl-60">
        <span>
          {info.label}
          {unit && ` (${unit})`}. Bars span each paper's published uncertainty.
        </span>
        {missing > 0 && (
          <span>
            No {info.label.toLowerCase()} in {missing} of the {sets.length} sets.
          </span>
        )}
      </figcaption>
    </figure>
  );
}

function PlotRow({ row, at, ticks }: { row: Row; at: (x: number) => string; ticks: number[] }) {
  const { set, m, lo, hi } = row;
  const isDefault = set.default === true;
  const uncertainty = formatUncertainty(m.uncertainty);
  const value = (
    <span className="flex min-w-0 flex-col">
      <span className="font-mono text-[13px] wrap-break-word tabular-nums">
        {formatMeasurement(m)}
      </span>
      {uncertainty && (
        <span className="font-mono text-[11px] wrap-break-word text-muted-foreground tabular-nums">
          {uncertainty}
        </span>
      )}
    </span>
  );

  return (
    <div className="col-span-full grid grid-cols-subgrid rounded-md transition-colors hover:bg-muted/40">
      <div className="flex min-w-0 flex-col justify-center gap-1 py-2 pr-3 pl-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <ReferenceLink reference={set.reference} />
          {isDefault && (
            <Badge
              variant="outline"
              className="h-4 border-nebula/50 px-1.5 text-[10px] text-nebula-soft"
            >
              Default
            </Badge>
          )}
        </span>
        {set.published && (
          <span className="font-mono text-[11px] text-muted-foreground">{set.published}</span>
        )}
        <span className="sm:hidden">{value}</span>
      </div>
      <div className="relative min-h-12">
        {ticks.map((t) => (
          <span
            key={t}
            aria-hidden="true"
            style={{ left: at(t) }}
            className="absolute inset-y-0 w-px bg-border/60"
          />
        ))}
        <Mark m={m} lo={lo} hi={hi} at={at} highlight={isDefault} />
      </div>
      <div className="hidden items-center py-2 pl-4 sm:flex">{value}</div>
    </div>
  );
}

/** A dot at the value, a bar across its uncertainty, or an arrow for a limit. */
function Mark({
  m,
  lo,
  hi,
  at,
  highlight,
}: {
  m: Measurement & { value: number };
  lo: number;
  hi: number;
  at: (x: number) => string;
  highlight: boolean;
}) {
  const color = highlight ? "bg-nebula-soft" : "bg-foreground/70";
  return (
    <>
      {hi > lo && (
        <span
          aria-hidden="true"
          style={{ left: at(lo), right: `calc(100% - ${at(hi)})` }}
          className={cn("absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full", color)}
        />
      )}
      {m.limit && (
        // A limit: an arrow from the bound toward the values it allows.
        <span
          aria-hidden="true"
          style={{ left: at(m.value) }}
          className={cn(
            "absolute top-1/2 flex -translate-y-1/2 items-center",
            m.limit === "upper" ? "-translate-x-full flex-row" : "flex-row-reverse",
          )}
        >
          <span
            className={cn(
              "size-0 border-y-4 border-y-transparent",
              m.limit === "upper" ? "border-r-6 border-r-current" : "border-l-6 border-l-current",
              highlight ? "text-nebula-soft" : "text-foreground/70",
            )}
          />
          <span className={cn("h-0.5 w-5", color)} />
        </span>
      )}
      <span
        style={{ left: at(m.value) }}
        className={cn(
          "absolute top-1/2 size-2.5 -translate-1/2 rounded-full ring-2 ring-card",
          color,
        )}
      />
    </>
  );
}

/** Every set in full: one row per paper, one column per quantity. */
function SetsTable({ sets, quantities }: { sets: Solution[]; quantities: string[] }) {
  // Text values, such as a spectral type, come after the numbers.
  const text = [
    ...new Set(
      sets.flatMap((s) =>
        s.measurements.filter((m) => typeof m.value === "string").map((m) => m.quantity),
      ),
    ),
  ];
  const columns = [...quantities, ...text.filter((q) => !quantities.includes(q))];

  return (
    <Card className="gap-0 py-0">
      <Table className="min-w-200">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="min-w-44 px-4 text-muted-foreground">Paper</TableHead>
            {columns.map((q) => {
              const unit = sets.flatMap((s) => s.measurements).find((m) => m.quantity === q)?.unit;
              const typeset = unit ? formatUnit(unit)?.text : null;
              return (
                <TableHead key={q} className="align-bottom text-muted-foreground">
                  {quantityInfo(q).label}
                  {typeset && <span className="block text-xs font-normal">{typeset}</span>}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sets.map((set, i) => (
            <TableRow key={i}>
              <TableCell className="px-4 py-3 align-top whitespace-normal">
                <span className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <ReferenceLink reference={set.reference} />
                    {set.default && (
                      <Badge
                        variant="outline"
                        className="h-4 border-nebula/50 px-1.5 text-[10px] text-nebula-soft"
                      >
                        Default
                      </Badge>
                    )}
                  </span>
                  {set.published && (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {set.published}
                    </span>
                  )}
                </span>
              </TableCell>
              {columns.map((q) => {
                const m = set.measurements.find((x) => x.quantity === q);
                const uncertainty = m && formatUncertainty(m.uncertainty);
                return (
                  <TableCell key={q} className="py-3 align-top whitespace-normal">
                    {m ? (
                      <span className="flex flex-col gap-0.5">
                        <span className="font-mono text-[13px] whitespace-nowrap tabular-nums">
                          {m.limit === "upper" ? "< " : m.limit === "lower" ? "> " : ""}
                          {formatValue(m.value)}
                        </span>
                        {m.basis && m.quantity !== "minimum_mass" && m.quantity !== "mass" && (
                          <span className="text-[11px] text-muted-foreground">{m.basis}</span>
                        )}
                        {uncertainty && (
                          <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
                            {uncertainty}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/50">—</span>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
