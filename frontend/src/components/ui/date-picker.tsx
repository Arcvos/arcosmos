import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { cn } from "cn";
import { dateOfDay, dayOfDate } from "#/lib/days";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { FIELD } from "./looks";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/**
 * A field whose answer is a day, chosen from a calendar: never an <input type="date">, whose
 * calendar is the browser's own. Its day is text, 2027-02-12, and empty for none. It goes in a
 * <Field> with the same `id`, whose label names it.
 */
export function DatePicker({
  id,
  value,
  onChange,
  placeholder = "Pick a date",
  autoFocus,
  "aria-describedby": describedBy,
}: {
  id: string;
  value: string;
  onChange: (day: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  "aria-describedby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const chosen = dateOfDay(value);

  function choose(day: string) {
    onChange(day);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          autoFocus={autoFocus}
          // Named by its label and its day: by the label alone, its day would go unread.
          aria-labelledby={`${id}-label ${id}-value`}
          aria-describedby={describedBy}
          className={cn(
            FIELD,
            "flex h-11 cursor-pointer items-center justify-between gap-3 bg-control text-left",
          )}
        >
          <span id={`${id}-value`} className={cn("truncate", !chosen && "text-muted-foreground")}>
            {chosen
              ? chosen.toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })
              : placeholder}
          </span>
          <CalendarIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label="Choose a date">
        <Calendar
          mode="single"
          required
          autoFocus
          selected={chosen}
          defaultMonth={chosen}
          onSelect={(date) => choose(dayOfDate(date))}
        />
        {chosen && (
          <Button variant="quiet" size="sm" className="mt-2 w-full" onClick={() => choose("")}>
            Clear the date
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
