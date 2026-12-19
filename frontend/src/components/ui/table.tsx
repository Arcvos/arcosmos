import { cn } from "cn";

/**
 * A table, which scrolls sideways where it doesn't fit. On a page it goes in a `flush` <Card>.
 * A column of numbers takes `numeric` on its head and its cells.
 */
export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  );
}

/**
 * Rows too full for a <Table> on a phone, such as a picture, a name and its buttons: a list that
 * lines up as a table does on a wide screen, and stacks on a narrow one. The head and the rows
 * take one set of columns, the page's own, from the width they fit (`md:grid md:grid-cols-…`).
 * The head is hidden below it: give it `hidden` too, and `aria-hidden`, since it heads no table.
 */
export const LIST_HEAD =
  "h-11 items-center border-b px-5 text-xs font-semibold whitespace-nowrap text-muted-foreground";

/** One row of it, an <li> under LIST_HEAD, in a list with `divide-y`. */
export const LIST_ROW = "px-5 py-3.5 transition-colors hover:bg-white/4";

export function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("[&_tr]:border-b", className)} {...props} />;
}

export function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr]:hover:bg-white/4 [&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

export function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn("border-b transition-colors data-[state=selected]:bg-muted", className)}
      {...props}
    />
  );
}

export function TableHead({
  className,
  numeric,
  ...props
}: React.ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-11 px-3 text-left align-middle text-xs font-semibold whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5",
        numeric && "text-right",
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({
  className,
  numeric,
  ...props
}: React.ComponentProps<"td"> & { numeric?: boolean }) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-3 py-2.5 align-middle whitespace-nowrap first:pl-5 last:pr-5",
        numeric && "text-right tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}
