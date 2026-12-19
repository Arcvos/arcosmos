// A page's tabs: words along a line, the one shown underlined. A card's are SEGMENTS
// (controls.tsx), which are a choice of a few, all in view.
import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "cn";
import { FOCUS } from "./looks";

/** The row of tabs, on its line. It scrolls sideways where it doesn't fit. */
export const TAB_LIST = "flex w-full min-w-0 overflow-x-auto border-b [scrollbar-width:none]";

/** One of them, a button with `aria-selected`. */
export const TAB = cn(
  FOCUS,
  "flex h-11 shrink-0 items-center gap-2 rounded-t-md border-b-2 border-transparent px-3.5 text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-inset aria-selected:border-nebula aria-selected:text-foreground",
);

export function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex min-w-0 flex-col gap-6", className)}
      {...props}
    />
  );
}

export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List data-slot="tabs-list" className={cn(TAB_LIST, className)} {...props} />
  );
}

/** A tab. `count`, after its word, is how many things are in it. */
export function TabsTrigger({
  className,
  count,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & { count?: number }) {
  return (
    <TabsPrimitive.Trigger data-slot="tabs-trigger" className={cn(TAB, className)} {...props}>
      {children}
      {count !== undefined && (
        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
          {count.toLocaleString("en-US")}
        </span>
      )}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("min-w-0 flex-1 text-sm outline-none", className)}
      {...props}
    />
  );
}
