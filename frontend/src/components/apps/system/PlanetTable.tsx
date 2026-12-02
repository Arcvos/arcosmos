import type { Measurement } from "api/rpc";
import { ArrowDownIcon } from "lucide-react";
import { cn } from "cn";
import { formatUncertainty, formatUnit, formatValue, isCalculated } from "#/components/apps/format";
import { Hint, ObjectLink } from "#/components/apps/parts";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { shortName, valueOf } from "./orbits";
import type { Planet } from "./types";

/** The table's columns: a quantity, or a quantity and its alternative (mass or M sin i). */
const COLUMNS: { quantities: string[]; label: string; hint?: string }[] = [
  { quantities: ["orbital_period"], label: "Period" },
  { quantities: ["semi_major_axis"], label: "Semi-major axis" },
  { quantities: ["eccentricity"], label: "Eccentricity" },
  { quantities: ["radius"], label: "Radius" },
  {
    quantities: ["mass", "minimum_mass"],
    label: "Mass",
    hint: "A true mass, or for most radial-velocity planets a minimum mass (M sin i), marked as such.",
  },
  { quantities: ["equilibrium_temperature"], label: "Eq. temperature" },
  {
    quantities: ["insolation_flux"],
    label: "Insolation",
    hint: "Flux received, relative to Earth's.",
  },
];

/** A column's unit, typeset, from the first planet that has a value. */
function columnUnit(planets: Planet[], quantities: string[]) {
  for (const p of planets) {
    for (const q of quantities) {
      const m = valueOf(p.measurements, q);
      if (m) return formatUnit(m.unit)?.text ?? null;
    }
  }
  return null;
}

/**
 * One star's planets with the archive's composite values, each exactly as published, with
 * its uncertainty. Hovering a row highlights the planet in the diagram, and the reverse.
 */
export function PlanetTable({
  planets,
  setCounts,
  selectedId,
  hoveredId,
  onHover,
  onCompare,
}: {
  planets: Planet[];
  /** How many published parameter sets each planet has, by id. */
  setCounts: Map<string, number>;
  selectedId: string | null;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onCompare: (id: string) => void;
}) {
  const columns = COLUMNS.map((c) => ({ ...c, unit: columnUnit(planets, c.quantities) }));

  return (
    <Table className="min-w-200">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="px-4 text-muted-foreground">Planet</TableHead>
          {columns.map((c) => (
            <TableHead key={c.label} className="align-bottom text-muted-foreground">
              <span className="flex items-center gap-1.5">
                {c.label}
                {c.hint && <Hint label={`About ${c.label}`}>{c.hint}</Hint>}
              </span>
              {c.unit && <span className="block text-xs font-normal">{c.unit}</span>}
            </TableHead>
          ))}
          <TableHead className="pr-4 text-right text-muted-foreground">
            <span className="sr-only">Published parameter sets</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {planets.map((planet) => {
          const sets = setCounts.get(planet.id) ?? 0;
          return (
            <TableRow
              key={planet.id}
              onPointerEnter={() => onHover(planet.id)}
              onPointerLeave={() => onHover(null)}
              data-state={planet.id === selectedId ? "selected" : undefined}
              className={cn(
                "data-[state=selected]:bg-nebula/12",
                planet.id === hoveredId && "bg-muted/50",
              )}
            >
              <TableCell className="px-4 py-3 align-top">
                <span className="flex items-baseline gap-2">
                  <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">
                    {shortName(planet.canonical_name) === planet.canonical_name
                      ? ""
                      : shortName(planet.canonical_name)}
                  </span>
                  <ObjectLink object={planet} className="whitespace-normal" />
                </span>
              </TableCell>
              {columns.map((c) => (
                <TableCell key={c.label} className="py-3 align-top whitespace-normal">
                  <ValueCell
                    measurement={c.quantities
                      .map((q) => valueOf(planet.measurements, q))
                      .find(Boolean)}
                    unit={c.unit}
                  />
                </TableCell>
              ))}
              <TableCell className="py-3 pr-4 text-right align-top">
                {sets > 0 && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => onCompare(planet.id)}
                    className="text-nebula-soft"
                  >
                    {sets} {sets === 1 ? "set" : "sets"}
                    <ArrowDownIcon data-icon="inline-end" />
                  </Button>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** A value as published, its uncertainty below, and its paper on hover. */
function ValueCell({
  measurement: m,
  unit,
}: {
  measurement: Measurement | undefined;
  unit: string | null;
}) {
  if (!m) return <span className="text-muted-foreground/60">—</span>;
  const sign = m.limit === "upper" ? "< " : m.limit === "lower" ? "> " : "";
  // The header gives the column's unit; a value in another unit says so.
  const ownUnit = formatUnit(m.unit)?.text ?? null;
  const uncertainty = formatUncertainty(m.uncertainty);
  const calculated = isCalculated(m);

  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              className="cursor-default font-mono text-[13px] wrap-break-word tabular-nums"
            >
              {sign}
              {formatValue(m.value)}
              {ownUnit !== unit && ownUnit && ` ${ownUnit}`}
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {calculated
              ? "Calculated by the archive, not taken from a paper"
              : (m.reference?.label ?? m.reference?.bibcode ?? "No reference given")}
          </TooltipContent>
        </Tooltip>
        {m.quantity === "minimum_mass" && (
          <Badge variant="outline" className="h-4 px-1 font-mono text-[10px]">
            M sin i
          </Badge>
        )}
        {calculated && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            calculated
          </Badge>
        )}
      </span>
      {uncertainty && (
        <span className="font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
          {uncertainty}
        </span>
      )}
    </span>
  );
}
