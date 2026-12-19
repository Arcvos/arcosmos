import { ArrowRightIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { ICON_TILE, PANEL } from "./looks";

/**
 * A card on a page: one thing, with its heading, its text, its buttons. `flush` for one that is
 * all table or list, whose rows reach its edges; `sm` for one of many in a row.
 */
export function Card({
  className,
  size = "md",
  flush = false,
  ...props
}: React.ComponentProps<"div"> & { size?: "sm" | "md"; flush?: boolean }) {
  return (
    <div
      data-slot="card"
      className={cn(
        PANEL,
        "flex min-w-0 flex-col text-sm",
        flush ? "gap-0 overflow-hidden" : size === "sm" ? "gap-2 p-4" : "gap-4 p-5",
        className,
      )}
      {...props}
    />
  );
}

/** A card's heading, and a line under it saying what's in it. */
export function CardTitle({
  as: Title = "h2",
  className,
  children,
  text,
}: {
  as?: "h2" | "h3";
  className?: string;
  children: React.ReactNode;
  text?: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <Title className="flex flex-wrap items-center gap-2 text-md font-semibold">{children}</Title>
      {text && <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>}
    </div>
  );
}

/** The square an icon sits in beside a name. */
export function IconTile({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <span className={cn(ICON_TILE, className)}>{children}</span>;
}

/**
 * What's in a card that is a link: its icon, its name with an arrow, what it leads to. The link
 * itself takes LINK_PANEL (looks.ts): `<Link to="/apps" className={LINK_PANEL}><LinkCard …/></Link>`.
 */
export function LinkCard({
  icon: Icon,
  title,
  as: Title = "h3",
  badge,
  children,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  /** The heading's level, one below the section the cards are in; `span` where they aren't headings. */
  as?: "h2" | "h3" | "span";
  badge?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <span className="flex w-full min-w-0 gap-4 p-5">
      {Icon && (
        <IconTile>
          <Icon />
        </IconTile>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-2">
          <Title className="text-md font-semibold">{title}</Title>
          {badge}
          <ArrowRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </span>
        {children && (
          <span className="text-sm leading-relaxed text-muted-foreground">{children}</span>
        )}
      </span>
    </span>
  );
}
