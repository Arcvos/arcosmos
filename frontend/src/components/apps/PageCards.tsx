// What an app's page holds under its frame, in the interface's own type: how to read what the
// app draws, the way to the lab built on it, and why there's nothing to draw.
import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Card } from "#/components/ui/card";
import { GLASS, PLAIN_BUTTON } from "./viewport/surface";

/** Why there's nothing to show, and what to do about it. */
export function Problem({
  icon: Icon = CircleAlertIcon,
  tone = "info",
  title,
  children,
}: {
  icon?: LucideIcon;
  /** `error` for one that isn't the query's: the API's, say. */
  tone?: "info" | "error";
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div
      role="alert"
      className={cn(
        GLASS,
        "flex w-full max-w-2xl items-start gap-3.5 rounded-[18px] px-5 py-5 shadow-none",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-5 shrink-0",
          tone === "error" ? "text-destructive" : "text-nebula-soft",
        )}
      />
      <div className="flex min-w-0 flex-col items-start gap-2 text-sm leading-relaxed text-muted-foreground">
        <p
          className={cn(
            "text-[17px] leading-snug font-semibold",
            tone === "error" ? "text-destructive" : "text-foreground",
          )}
        >
          {title}
        </p>
        {children}
      </div>
    </div>
  );
}

/** One thing to know of the drawing: its axes, what it leaves out. */
export function Reading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="gap-2 px-5 py-5">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
    </Card>
  );
}

/** The lab built on the app, for a teacher who found the app first. */
export function LabPointer({
  lab,
  title,
  children,
}: {
  /** The lab's id. */
  lab: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex-row flex-wrap items-center justify-between gap-4 px-5 py-5">
      <div className="flex max-w-2xl flex-col gap-1">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
      </div>
      <Link to="/labs/$lab" params={{ lab }} className={PLAIN_BUTTON}>
        The lab
        <ArrowRightIcon />
      </Link>
    </Card>
  );
}
