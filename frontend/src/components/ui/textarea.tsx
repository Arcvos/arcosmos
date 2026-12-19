import { cn } from "cn";
import { FIELD } from "./looks";

/** A field of several lines, as tall as what's typed in it. */
export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(FIELD, "field-sizing-content min-h-24 py-2.5 leading-relaxed", className)}
      {...props}
    />
  );
}
