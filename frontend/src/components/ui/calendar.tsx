import { useEffect, useRef } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { DayPicker, type DayButtonProps } from "react-day-picker";
import { cn } from "cn";
import { buttonLook } from "./button";
import { FOCUS } from "./looks";

/**
 * A month to choose a day from: shadcn's calendar, in the site's looks. In a form it is a
 * <DatePicker>'s.
 */
export function Calendar({
  className,
  classNames,
  components,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      showOutsideDays
      className={cn("w-fit", className)}
      classNames={{
        months: "relative",
        month: "flex flex-col gap-2",
        nav: "absolute inset-x-0 top-0 flex items-center justify-between",
        button_previous: buttonLook({ variant: "quiet", size: "icon-sm" }, NAV_BUTTON),
        button_next: buttonLook({ variant: "quiet", size: "icon-sm" }, NAV_BUTTON),
        month_caption: "flex h-9 items-center justify-center px-9",
        caption_label: "text-sm font-semibold",
        month_grid: "border-collapse",
        weekdays: "flex",
        weekday: "w-9 py-1 text-center text-xs font-normal text-muted-foreground",
        week: "mt-0.5 flex",
        day: "size-9 p-0 text-center",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? <ChevronLeftIcon /> : <ChevronRightIcon />,
        DayButton: CalendarDay,
        ...components,
      }}
      {...props}
    />
  );
}

const NAV_BUTTON = "aria-disabled:pointer-events-none aria-disabled:opacity-50";

function CalendarDay({ day: _day, modifiers, className, ...props }: DayButtonProps) {
  // The arrow keys move the calendar's day; the focus follows it.
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        FOCUS,
        "flex size-9 cursor-pointer items-center justify-center rounded-lg border border-transparent text-sm tabular-nums transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40",
        modifiers.outside && "text-muted-foreground",
        modifiers.today && "border-input bg-muted font-semibold",
        modifiers.selected &&
          "border-transparent bg-nebula font-semibold text-foreground hover:bg-nebula-deep",
        className,
      )}
      {...props}
    />
  );
}
