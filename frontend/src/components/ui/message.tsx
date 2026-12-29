import { CircleAlertIcon, CircleCheckIcon, InfoIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { PANEL, WELL } from "./looks";

const TONES = {
  info: { icon: InfoIcon, color: "text-nebula-soft", title: "text-foreground" },
  /** It went as it should have. */
  done: { icon: CircleCheckIcon, color: "text-nebula-soft", title: "text-foreground" },
  /** Something failed that isn't the reader's doing, or can't be undone. */
  error: { icon: CircleAlertIcon, color: "text-destructive", title: "text-destructive" },
} as const;

/** Why a form or a button didn't do what it was asked, in a line beside it. */
export function Problem({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      role="alert"
      className={cn("text-sm leading-relaxed text-destructive", className)}
      {...props}
    />
  );
}

/**
 * Something the page has to say: why there's nothing to show and what to do about it, what
 * failed, what was done. `inset` for one inside a card.
 */
export function Message({
  icon,
  tone = "info",
  title,
  inset = false,
  className,
  children,
}: {
  icon?: LucideIcon;
  tone?: keyof typeof TONES;
  title: React.ReactNode;
  inset?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const look = TONES[tone];
  const Icon = icon ?? look.icon;
  return (
    <div
      role="alert"
      className={cn(
        "flex w-full items-start gap-3.5",
        inset ? cn(WELL, "gap-3 p-4") : cn(PANEL, "max-w-2xl p-5"),
        className,
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn("shrink-0", inset ? "mt-px size-4.5" : "mt-0.5 size-5", look.color)}
      />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2 text-sm leading-relaxed text-muted-foreground">
        <p className={cn("leading-snug font-semibold wrap-anywhere", inset ? "text-sm" : "text-lg", look.title)}>
          {title}
        </p>
        {children}
      </div>
    </div>
  );
}
