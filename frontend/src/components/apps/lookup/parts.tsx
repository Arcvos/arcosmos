// Small pieces the object lookup app's panels share.
import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, InfoIcon } from "lucide-react";
import type { CatalogInfo, Reference, Source } from "api/rpc";
import { cn } from "cn";
import { Badge } from "#/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { catalogShortName, objectTypeLabel } from "./format";

/** A catalog and release, with the record key on hover. */
export function SourceLabel({ source, catalogs }: { source: Source; catalogs: CatalogInfo[] }) {
  const name = catalogShortName(source.catalog, catalogs);
  const label = (
    // In a narrow column the release drops below the name rather than splitting it.
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="whitespace-nowrap text-foreground/90">{name}</span>
      {source.release && (
        <span className="font-mono text-[11px] text-muted-foreground">{source.release}</span>
      )}
    </span>
  );
  if (!source.record) return label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-default rounded-sm">
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {name} record <span className="font-mono">{source.record}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/** A publication: its label or bibcode, linked to ADS when the API gives a link. */
export function ReferenceLink({ reference }: { reference: Reference | null | undefined }) {
  if (!reference) return <span className="text-muted-foreground/60">—</span>;
  const text = reference.label ?? reference.bibcode ?? "Reference";
  if (!reference.url) return <span className="font-mono text-xs">{text}</span>;
  return (
    <a
      href={reference.url}
      target="_blank"
      rel="noreferrer"
      title={reference.bibcode}
      className={cn(
        "text-nebula-soft underline-offset-3 hover:text-foreground hover:underline",
        !reference.label && "font-mono text-xs",
      )}
    >
      {text}
      {/* Inline, so it stays after the last word when the text wraps. */}
      <ArrowUpRightIcon className="ml-0.5 inline size-3 align-[-1px]" />
    </a>
  );
}

/** An info icon that explains a term on hover or focus. */
export function Hint({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <InfoIcon className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-pretty">{children}</TooltipContent>
    </Tooltip>
  );
}

export function TypeBadge({ type, className }: { type: string | null; className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "capitalize",
        type === null ? "text-muted-foreground" : "border-nebula/50 text-nebula-soft",
        className,
      )}
    >
      {objectTypeLabel(type)}
    </Badge>
  );
}

/** A link to another object in the lookup app, by id so it can't resolve to a namesake. */
export function ObjectLink({
  object,
  className,
  children,
}: {
  object: { id: string; canonical_name: string };
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <Link
      to="/apps/lookup"
      search={{ q: object.id }}
      className={cn(
        "font-medium text-foreground underline-offset-3 hover:text-nebula-soft hover:underline",
        className,
      )}
    >
      {children ?? object.canonical_name}
    </Link>
  );
}

/** The short explanation at the top of a panel. */
export function PanelNote({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[72ch] text-sm leading-relaxed text-muted-foreground">{children}</p>;
}

/** A panel's subsection heading. */
export function PanelHeading({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h3 className="flex items-baseline gap-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
      {children}
      {count !== undefined && <span className="font-mono tracking-normal">{count}</span>}
    </h3>
  );
}
