import { ArrowRightIcon, type LucideIcon } from "lucide-react";
import { Slot } from "radix-ui";
import { cn } from "cn";
import { ICON_TILE, PANEL } from "./looks";

/** The space round what's in a card, and between its parts. */
const PADDING = {
  /** One of many in a row. */
  sm: "gap-2 p-4",
  md: "gap-4 p-5",
  /** One that holds most of its page: a question and its answers, a lab to assign. */
  lg: "gap-5 p-5 sm:p-7",
} as const;

/**
 * A card on a page: one thing, with its heading, its text, its buttons. `flush` for one whose
 * table, list or picture reaches its edges, where what doesn't goes in a <CardBody>. A form or a
 * section can be the card itself, `asChild`.
 */
export function Card({
  className,
  size = "md",
  flush = false,
  asChild = false,
  ...props
}: React.ComponentProps<"div"> & {
  size?: keyof typeof PADDING;
  flush?: boolean;
  asChild?: boolean;
}) {
  const Element = asChild ? Slot.Root : "div";
  return (
    <Element
      data-slot="card"
      className={cn(
        PANEL,
        "flex min-w-0 flex-col text-sm",
        flush ? "gap-0 overflow-hidden" : PADDING[size],
        className,
      )}
      {...props}
    />
  );
}

/**
 * The part of a `flush` card that keeps its space: over its table, or beside its picture. Over a
 * table or a list it stays `md`, whose edge is where their rows' text starts.
 */
export function CardBody({
  className,
  size = "md",
  ...props
}: React.ComponentProps<"div"> & { size?: keyof typeof PADDING }) {
  return (
    <div
      data-slot="card-body"
      className={cn("flex min-w-0 flex-col", PADDING[size], className)}
      {...props}
    />
  );
}

const TITLE = {
  md: { title: "text-md font-semibold", text: "text-sm leading-relaxed text-muted-foreground" },
  /** For a card that holds most of its page, where the text is there to be read. */
  lg: { title: "heading text-xl", text: "text-md leading-relaxed text-foreground/85" },
} as const;

/** A card's heading, and a line under it saying what's in it. */
export function CardTitle({
  as: Title = "h2",
  size = "md",
  className,
  children,
  text,
}: {
  as?: "h2" | "h3";
  /** As the card's: `lg` in one that holds most of its page. */
  size?: keyof typeof TITLE;
  className?: string;
  children: React.ReactNode;
  text?: React.ReactNode;
}) {
  const look = TITLE[size];
  return (
    <div className={cn("flex min-w-0 flex-col", size === "lg" ? "gap-1.5" : "gap-1", className)}>
      <Title className={cn("flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere", look.title)}>
        {children}
      </Title>
      {text && <p className={look.text}>{text}</p>}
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
