// An HTTP method and a status, each in the same color wherever the docs name a route.
import { cn } from "cn";

const CHIP = "shrink-0 rounded-md py-0.5 text-center font-mono text-2xs leading-5 font-semibold";

const METHOD_TONES: Record<string, string> = {
  GET: "bg-nebula/20 text-nebula-soft",
  POST: "bg-cool/15 text-cool",
  DELETE: "bg-destructive/15 text-destructive",
};

export function Method({ method, className }: { method: string; className?: string }) {
  return (
    <span
      className={cn(CHIP, "w-14", METHOD_TONES[method] ?? "bg-muted text-foreground", className)}
    >
      {method}
    </span>
  );
}

const STATUS_TONES: Record<string, string> = {
  2: "bg-nebula/20 text-nebula-soft",
  3: "bg-cool/15 text-cool",
  4: "bg-warm/15 text-warm",
  5: "bg-destructive/15 text-destructive",
};

export function Status({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        CHIP,
        "w-12",
        STATUS_TONES[status[0] ?? ""] ?? "bg-muted text-foreground",
        className,
      )}
    >
      {status}
    </span>
  );
}
