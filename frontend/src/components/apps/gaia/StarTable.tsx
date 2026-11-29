import { useState } from "react";
import { cn } from "cn";
import { Hint } from "#/components/apps/parts";
import { Button } from "#/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { designation, parallaxIsPoor, starKey, starName } from "./stars";
import type { NearbyStar } from "./types";
import { QuantityValue } from "./values";

const STEP = 100;

/**
 * Every star on the map, nearest the center first, as the API orders them. Picking a row
 * picks the star on the map. The map can't be read without sight; this table can.
 */
export function StarTable({
  stars,
  centerName,
  selected,
  onPick,
}: {
  stars: NearbyStar[];
  centerName: string;
  selected: string | null;
  onPick: (key: string) => void;
}) {
  const [shown, setShown] = useState(STEP);
  // A star picked on the map shows up here, however far down it is.
  const selectedIndex = selected ? stars.findIndex((s) => starKey(s) === selected) : -1;
  const visible = Math.max(shown, selectedIndex + 1);

  return (
    <div className="flex flex-col gap-2">
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Star</TableHead>
            <TableHead>From {centerName}</TableHead>
            <TableHead>From the Sun</TableHead>
            <TableHead>Gaia G</TableHead>
            <TableHead>BP − RP</TableHead>
            <TableHead>
              <span className="inline-flex items-center gap-1">
                Absolute G
                <Hint label="About absolute G">
                  Derived by the API from G and the parallax. Its uncertainty is null where G's
                  error isn't carried, which is every GCNS row.
                </Hint>
              </span>
            </TableHead>
            <TableHead className="text-right">Planets</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {stars.slice(0, visible).map((star) => {
            const key = starKey(star);
            const name = starName(star);
            const poor = parallaxIsPoor(star);
            return (
              <TableRow
                key={key}
                data-state={key === selected ? "selected" : undefined}
                onClick={() => onPick(key)}
                className="cursor-pointer align-top"
              >
                <TableCell className="max-w-56 whitespace-normal">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onPick(key);
                    }}
                    className="text-left font-medium underline-offset-3 hover:text-nebula-soft hover:underline"
                  >
                    {name}
                  </button>
                  {star.object && (
                    <span className="block font-mono text-[11px] text-muted-foreground">
                      {designation(star.designations)}
                    </span>
                  )}
                  {poor && (
                    <span className="block text-[11px] text-warm">Parallax error over 20%</span>
                  )}
                </TableCell>
                <TableCell>
                  <QuantityValue q={star.distance} />
                </TableCell>
                <TableCell>
                  <QuantityValue q={star.distance_from_sun} />
                </TableCell>
                <TableCell>
                  <QuantityValue q={star.photometry.g_mag} />
                </TableCell>
                <TableCell>
                  <QuantityValue q={star.photometry.bp_rp} />
                </TableCell>
                <TableCell>
                  <QuantityValue q={star.photometry.absolute_g_mag} />
                </TableCell>
                <TableCell
                  className={cn(
                    "text-right font-mono",
                    star.planet_count > 0 ? "text-nebula-soft" : "text-muted-foreground",
                  )}
                >
                  {star.planet_count}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {visible < stars.length && (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          onClick={() => setShown(visible + STEP)}
        >
          Show {Math.min(STEP, stars.length - visible)} more of {stars.length - visible}
        </Button>
      )}
    </div>
  );
}
