// Small pieces the demo apps share.
import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, InfoIcon } from "lucide-react";
import type { CatalogInfo, Reference, Resolution, Source, Uncertainty } from "api/rpc";
import { cn } from "cn";
import { Badge } from "#/components/ui/badge";
import { Card, CardTitle } from "#/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { idPath } from "#/lib/object-paths";
import { objectLink } from "#/lib/object-routes";
import { LINK, WELL } from "#/components/ui/looks";
import { Code, ExternalLink } from "#/components/ui/prose";
import { CopyButton } from "./CopyButton";
import type { AppRoute } from "./SearchForm";
import {
  catalogShortName,
  formatConfidence,
  formatUncertainty,
  nameMatchLabel,
  objectTypeLabel,
  sentenceCase,
} from "./format";

/** A catalog and release, with the record key on hover. */
export function SourceLabel({ source, catalogs }: { source: Source; catalogs: CatalogInfo[] }) {
  const name = catalogShortName(source.catalog, catalogs);
  const label = (
    // In a narrow column the release drops below the name, which wraps only where it's too long.
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="text-foreground/85">{name}</span>
      {source.release && (
        <span className="font-mono text-2xs text-muted-foreground">{source.release}</span>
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
  if (!reference) return <span className="text-muted-foreground">—</span>;
  const text = reference.label ?? reference.bibcode ?? "Reference";
  if (!reference.url) return <span className="font-mono text-xs">{text}</span>;
  return (
    <a
      href={reference.url}
      target="_blank"
      rel="noreferrer"
      title={reference.bibcode}
      className={cn(LINK, !reference.label && "font-mono text-xs whitespace-nowrap")}
    >
      {text}
      {/* Inline, so it stays after the last word when the text wraps. */}
      <ArrowUpRightIcon className="ml-0.5 inline size-3 align-[-1px]" />
    </a>
  );
}

/**
 * An uncertainty for a narrow column: an asymmetric one as its two sides, one over the
 * other, rather than wrapped at the slash. Otherwise as `formatUncertainty` gives it.
 */
export function CompactUncertainty({ u }: { u: Uncertainty | null }) {
  if (u?.kind === "asymmetric" && !(u.plus !== null && u.minus !== null && u.plus === -u.minus)) {
    return (
      <span className="flex flex-col leading-tight">
        <span>+{u.plus ?? "?"}</span>
        <span>{u.minus ?? "?"}</span>
      </span>
    );
  }
  return formatUncertainty(u);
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

/** An object's canonical type. `source`, on hover or focus, says where the type comes from. */
export function TypeBadge({
  type,
  source,
  className,
}: {
  type: string | null;
  source?: string;
  className?: string;
}) {
  const badge = (
    <Badge
      variant="outline"
      tabIndex={source ? 0 : undefined}
      className={cn(
        type === null ? "text-muted-foreground" : "border-nebula/60 text-nebula-soft",
        source && "cursor-help",
        className,
      )}
    >
      {sentenceCase(objectTypeLabel(type))}
    </Badge>
  );
  if (!source) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{source}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A link to an object: its page (/stars/…, lib/object-paths.ts), or its result in the app
 * `to` names. Either way by its id, so it can't lead to a namesake; an object's page then
 * moves to its name where the name leads back. `newTab` opens it in a new tab, for pages
 * whose state a visit away would lose. `nofollow` asks crawlers not to follow it, for a list
 * on every object's page: they walked from star to star through the whole catalog.
 */
export function ObjectLink({
  object,
  to = "/apps/lookup",
  newTab = false,
  nofollow = false,
  className,
  children,
}: {
  object: { id: string; canonical_name: string; object_type?: string | null };
  /** An app to show the object in; the lookup (the default) means the object's page. */
  to?: AppRoute;
  newTab?: boolean;
  nofollow?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const rel = [newTab && "noreferrer", nofollow && "nofollow"].filter(Boolean).join(" ");
  const target =
    to === "/apps/lookup" ? objectLink(idPath(object)) : { to, search: { q: object.id } };
  return (
    <Link
      {...target}
      {...(newTab && { target: "_blank" })}
      {...(rel && { rel })}
      className={cn(
        "rounded-sm font-semibold text-foreground underline-offset-4 transition-colors hover:text-nebula-soft hover:underline",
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

/** A count in an overview card. */
export function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="heading text-2xl">{value.toLocaleString("en-US")}</dd>
    </div>
  );
}

/**
 * How the query became an object, and what else it could have named. The other
 * candidates link to `to`, the app the reader is in.
 */
export function ResolutionNote({
  resolution,
  catalogs,
  to,
}: {
  resolution: Resolution;
  catalogs: CatalogInfo[];
  to?: AppRoute;
}) {
  if (resolution.method === "object_id") {
    return (
      <p className="text-sm text-muted-foreground">
        Looked up by its Arcosmos object id
        {resolution.merged_from && (
          <>
            , which was merged from <Code>{resolution.merged_from}</Code>
          </>
        )}
        .
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
      <p>
        <span className="text-foreground">“{resolution.query}”</span> matched{" "}
        <Code>{resolution.matched_identifier}</Code>, {nameMatchLabel(resolution.match)}, as{" "}
        {catalogShortName(resolution.source_catalog, catalogs)} lists it. Confidence{" "}
        {formatConfidence(resolution.confidence)}.
      </p>
      {resolution.chosen_by === "citations" && (
        <p>
          Other objects go by this name too. This one was chosen because SIMBAD lists at least ten
          times as many publications about it
          {resolution.other_candidates[0]?.citations != null &&
            ` (${resolution.other_candidates[0].citations} for the next)`}
          .
        </p>
      )}
      {resolution.other_candidates.length > 0 && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span>It could also name</span>
          {resolution.other_candidates.map((c, i) => (
            <span key={c.id}>
              <ObjectLink object={c} to={to} />
              <span className="ml-1 text-xs">({objectTypeLabel(c.object_type)})</span>
              {i < resolution.other_candidates.length - 1 && ","}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** A catalog a response drew on: its release, its license and how to cite it. */
export function CatalogCard({ catalog }: { catalog: CatalogInfo }) {
  return (
    <Card className="w-full gap-3">
      <CardTitle as="h3" text={catalog.provider}>
        {catalog.name}
        {catalog.release && <Badge className="font-mono">{catalog.release}</Badge>}
      </CardTitle>
      {catalog.license && (
        <p className="text-xs">
          <span className="text-muted-foreground">License </span>
          {catalog.license}
        </p>
      )}
      {catalog.citation && (
        <div className={cn(WELL, "flex items-start gap-2 py-2 pr-2 pl-4")}>
          <p className="min-w-0 flex-1 py-1 text-xs leading-relaxed wrap-anywhere text-foreground/85">
            {catalog.citation}
          </p>
          <CopyButton text={catalog.citation} label="Copy citation" />
        </div>
      )}
      {catalog.homepage_url && (
        <ExternalLink href={catalog.homepage_url} className="w-fit text-xs">
          Catalog homepage
        </ExternalLink>
      )}
    </Card>
  );
}

/** A heading on an app's page, under its frame. */
export function PanelHeading({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <h3 className="heading flex items-baseline gap-2.5 text-lg">
      {children}
      {count !== undefined && (
        <span className="font-sans text-sm font-semibold text-muted-foreground tabular-nums font-stretch-normal">
          {count.toLocaleString("en-US")}
        </span>
      )}
    </h3>
  );
}
