// A field with something in it beside what's typed: a search's icon and its arrow.
import { cn } from "cn";
import { Button, type ButtonLook } from "./button";

/** The box, which takes the field's look. A search over a drawing takes SEARCH_BOX (looks.ts). */
export function InputGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      role="group"
      className={cn(
        "relative flex h-11 w-full min-w-0 items-center rounded-lg border border-input bg-white/5 transition-colors has-disabled:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-2 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[aria-invalid=true]]:border-destructive",
        className,
      )}
      {...props}
    />
  );
}

/** What's at one end of the field. A press on it goes to the field, unless it's a button. */
export function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: React.ComponentProps<"div"> & { align?: "inline-start" | "inline-end" }) {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        "flex cursor-text items-center justify-center gap-2 text-sm text-muted-foreground select-none [&>svg]:size-4",
        align === "inline-start" ? "order-first pl-3" : "order-last pr-1",
        className,
      )}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        event.currentTarget.parentElement?.querySelector("input")?.focus();
      }}
      {...props}
    />
  );
}

/** A button in the field: send, clear. */
export function InputGroupButton({
  type = "button",
  variant = "quiet",
  size = "icon-sm",
  ...props
}: Omit<React.ComponentProps<typeof Button>, keyof ButtonLook> & ButtonLook) {
  return <Button type={type} variant={variant} size={size} {...props} />;
}

export function InputGroupInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input-group-control"
      className={cn(
        "h-full w-full min-w-0 flex-1 bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm",
        className,
      )}
      {...props}
    />
  );
}
