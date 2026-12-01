import { Fragment, useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  ClipboardCopyIcon,
  DownloadIcon,
  LoaderCircleIcon,
  RotateCwIcon,
  Undo2Icon,
} from "lucide-react";
import type { Candidate, CatalogInfo } from "api/rpc";
import { cn } from "cn";
import { ApiCallsSheet, type ApiCall } from "#/components/apps/ApiCallsSheet";
import { useCopy } from "#/components/apps/CopyButton";
import {
  catalogShortName,
  formatConfidence,
  formatDec,
  formatRa,
  formatUncertainty,
  nameMatchLabel,
} from "#/components/apps/format";
import {
  CatalogCard,
  Hint,
  ObjectLink,
  PanelHeading,
  PanelNote,
  SourceLabel,
  TypeBadge,
} from "#/components/apps/parts";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#/components/ui/table";
import { toCsv, toJson, toTsv } from "./list";
import {
  rowStatus,
  type AmbiguousEntry,
  type ResolvedEntry,
  type Row,
  type RowStatus,
} from "./types";

const STATUSES: { status: RowStatus; label: string; dot: string }[] = [
  { status: "resolved", label: "Resolved", dot: "bg-nebula" },
  { status: "ambiguous", label: "Ambiguous", dot: "bg-warm" },
  { status: "not_found", label: "Not found", dot: "bg-muted-foreground" },
  { status: "invalid", label: "Invalid", dot: "bg-destructive" },
  { status: "error", label: "Failed", dot: "bg-destructive" },
];

const COLUMN_COUNT = 8;

/** A choice being made for an ambiguous line, or one that failed (`error`). */
export interface Choosing {
  line: number;
  candidate: string;
  error?: string;
}

/** The resolved list: a summary to filter by, the exports, the table and the catalogs. */
export function ResultsView({
  rows,
  catalogs,
  calls,
  origin,
  generatedAt,
  busy,
  choosing,
  onChoose,
  onUndoChoice,
  onRetry,
}: {
  rows: Row[];
  catalogs: CatalogInfo[];
  calls: ApiCall[];
  origin: string | null;
  generatedAt: string;
  /** True while lines are still being resolved: choices and exports wait. */
  busy: boolean;
  choosing: Choosing | null;
  onChoose: (row: Row, candidate: Candidate) => void;
  onUndoChoice: (row: Row) => void;
  onRetry: () => void;
}) {
  const [filter, setFilter] = useState<RowStatus | "all">("all");
  const counts = Object.fromEntries(STATUSES.map((s) => [s.status, 0])) as Record<
    RowStatus,
    number
  >;
  for (const row of rows) counts[rowStatus(row)]++;
  // A filter whose last line was chosen away shows everything again.
  const active = filter !== "all" && counts[filter] === 0 ? "all" : filter;
  const shown = active === "all" ? rows : rows.filter((row) => rowStatus(row) === active);
  const failed = rows.find((row) => row.error)?.error;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Show lines" className="flex flex-wrap gap-1.5">
          <FilterButton
            label="All"
            count={rows.length}
            active={active === "all"}
            onClick={() => setFilter("all")}
          />
          {STATUSES.filter((s) => counts[s.status] > 0).map((s) => (
            <FilterButton
              key={s.status}
              label={s.label}
              dot={s.dot}
              count={counts[s.status]}
              active={active === s.status}
              onClick={() => setFilter(s.status)}
            />
          ))}
        </div>
        <Exports
          rows={rows}
          catalogs={catalogs}
          calls={calls}
          origin={origin}
          generatedAt={generatedAt}
          disabled={busy}
        />
      </div>

      {failed && !busy && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>
            {counts.error === 1 ? "A line wasn't" : `${counts.error} lines weren't`} resolved
          </AlertTitle>
          <AlertDescription>
            <p>{failed.message}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCwIcon data-icon="inline-start" />
              Try {counts.error === 1 ? "it" : "them"} again
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Card className="gap-0 py-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-12 px-4 text-right text-muted-foreground">Line</TableHead>
              <TableHead className="text-muted-foreground">Status</TableHead>
              <TableHead className="text-muted-foreground">Query</TableHead>
              <TableHead className="text-muted-foreground">Object</TableHead>
              <TableHead className="text-muted-foreground">RA (°)</TableHead>
              <TableHead className="text-muted-foreground">Dec (°)</TableHead>
              <TableHead className="text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  Position from
                  <Hint label="About positions">
                    As the catalog publishes it, in its frame and at its epoch. No proper motion is
                    applied.
                  </Hint>
                </span>
              </TableHead>
              <TableHead className="pr-4 text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  Matched
                  <Hint label="About matches">
                    The identifier the line matched, how it relates to the object's own names, and
                    the resolver's confidence.
                  </Hint>
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <ResultRow
                key={row.line}
                row={row}
                catalogs={catalogs}
                busy={busy}
                choosing={choosing?.line === row.line ? choosing : null}
                onChoose={onChoose}
                onUndoChoice={onUndoChoice}
              />
            ))}
          </TableBody>
        </Table>
      </Card>

      {catalogs.length > 0 && (
        <section className="mt-4 flex flex-col gap-3">
          <PanelHeading count={catalogs.length}>Catalogs and how to cite them</PanelHeading>
          <PanelNote>
            The catalogs the names were matched in and the positions come from, with the release
            read and its terms. The JSON export carries them too.
          </PanelNote>
          <ul className="grid gap-3 lg:grid-cols-2">
            {catalogs.map((catalog) => (
              <li key={catalog.id} className="flex">
                <CatalogCard catalog={catalog} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FilterButton({
  label,
  dot,
  count,
  active,
  onClick,
}: {
  label: string;
  dot?: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] transition-colors",
        active
          ? "border-nebula/60 bg-secondary text-foreground"
          : "border-border bg-background/40 text-foreground/80 hover:border-nebula/40 hover:text-foreground",
      )}
    >
      {dot && <span aria-hidden="true" className={cn("size-1.5 rounded-full", dot)} />}
      {label}
      <span className="font-mono text-xs text-muted-foreground">{count}</span>
    </button>
  );
}

/** Saves `text` as a file. */
function download(text: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Every line, whatever the filter shows, as CSV, JSON or a table to paste. */
function Exports({
  rows,
  catalogs,
  calls,
  origin,
  generatedAt,
  disabled,
}: {
  rows: Row[];
  catalogs: CatalogInfo[];
  calls: ApiCall[];
  origin: string | null;
  generatedAt: string;
  disabled: boolean;
}) {
  const { copied, copy } = useCopy();
  const stem = `arcosmos-resolved-${generatedAt.slice(0, 10)}`;
  const title = `All ${rows.length} lines`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        title={title}
        disabled={disabled}
        onClick={() => download(toCsv(rows), `${stem}.csv`, "text/csv;charset=utf-8")}
      >
        <DownloadIcon data-icon="inline-start" />
        CSV
      </Button>
      <Button
        variant="outline"
        size="sm"
        title={title}
        disabled={disabled}
        onClick={() =>
          download(toJson(rows, catalogs, generatedAt), `${stem}.json`, "application/json")
        }
      >
        <DownloadIcon data-icon="inline-start" />
        JSON
      </Button>
      <Button
        variant="outline"
        size="sm"
        title={`${title}, tab-separated, to paste into a spreadsheet`}
        disabled={disabled}
        onClick={() => copy(toTsv(rows))}
      >
        {copied ? (
          <CheckIcon data-icon="inline-start" className="text-nebula-soft" />
        ) : (
          <ClipboardCopyIcon data-icon="inline-start" />
        )}
        {copied ? "Copied" : "Copy table"}
      </Button>
      {origin && calls.length > 0 && <ApiCallsSheet origin={origin} calls={calls} />}
    </div>
  );
}

function StatusLabel({ status }: { status: RowStatus }) {
  const s = STATUSES.find((x) => x.status === status)!;
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground/85">
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

function ResultRow({
  row,
  catalogs,
  busy,
  choosing,
  onChoose,
  onUndoChoice,
}: {
  row: Row;
  catalogs: CatalogInfo[];
  busy: boolean;
  choosing: Choosing | null;
  onChoose: (row: Row, candidate: Candidate) => void;
  onUndoChoice: (row: Row) => void;
}) {
  const [open, setOpen] = useState(false);
  const entry = row.entry;
  const status = rowStatus(row);

  return (
    <Fragment>
      <TableRow className="align-top">
        <TableCell className="px-4 pt-3 text-right font-mono text-xs text-muted-foreground">
          {row.line}
        </TableCell>
        <TableCell className="pt-3">
          <StatusLabel status={status} />
        </TableCell>
        <TableCell className="max-w-56 pt-3">
          <span title={row.query} className="block truncate font-mono text-[13px]">
            {row.query}
          </span>
        </TableCell>
        {entry?.status === "resolved" ? (
          <ResolvedCells
            row={row}
            entry={entry}
            catalogs={catalogs}
            busy={busy}
            onUndoChoice={onUndoChoice}
          />
        ) : (
          <TableCell colSpan={COLUMN_COUNT - 3} className="pt-3 pr-4 text-muted-foreground">
            {entry?.status === "ambiguous" ? (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                Fits {entry.candidates.length} objects equally well.
                <Button
                  variant="outline"
                  size="xs"
                  aria-expanded={open}
                  onClick={() => setOpen(!open)}
                >
                  Choose one
                  <ChevronDownIcon
                    data-icon="inline-end"
                    className={cn("transition-transform", open && "rotate-180")}
                  />
                </Button>
              </span>
            ) : entry?.status === "not_found" && entry.suggestions?.length ? (
              <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
                {entry.message} Did you mean
                {entry.suggestions.map((s, i) => (
                  <span key={s.id}>
                    <ObjectLink object={s} newTab />
                    {i < entry.suggestions!.length - 1 ? "," : "?"}
                  </span>
                ))}
              </span>
            ) : entry ? (
              entry.message
            ) : (
              row.error?.message
            )}
          </TableCell>
        )}
      </TableRow>
      {entry?.status === "ambiguous" && open && (
        <CandidatesRow
          row={row}
          entry={entry}
          busy={busy}
          choosing={choosing}
          onChoose={onChoose}
        />
      )}
    </Fragment>
  );
}

function ResolvedCells({
  row,
  entry,
  catalogs,
  busy,
  onUndoChoice,
}: {
  row: Row;
  entry: ResolvedEntry;
  catalogs: CatalogInfo[];
  busy: boolean;
  onUndoChoice: (row: Row) => void;
}) {
  const p = entry.position;
  const r = entry.resolution;
  const context = p && [p.frame, p.epoch !== null && `J${p.epoch}`].filter(Boolean).join(" · ");
  const uncertainty = p && formatUncertainty(p.uncertainty);

  return (
    <>
      <TableCell className="pt-3">
        <div className="flex flex-col items-start gap-1">
          <ObjectLink object={entry.object} newTab />
          <TypeBadge type={entry.object.object_type} className="h-5 text-[11px]" />
        </div>
      </TableCell>
      {p ? (
        <>
          <TableCell className="pt-3">
            <div className="font-mono text-[13px]">{p.ra}</div>
            <div className="font-mono text-[11px] text-muted-foreground">{formatRa(p.ra)}</div>
          </TableCell>
          <TableCell className="pt-3">
            <div className="font-mono text-[13px]">{p.dec}</div>
            <div className="font-mono text-[11px] text-muted-foreground">{formatDec(p.dec)}</div>
          </TableCell>
          <TableCell className="pt-3 text-[13px]">
            {p.source ? (
              <SourceLabel source={p.source} catalogs={catalogs} />
            ) : (
              <span className="text-muted-foreground">Source not recorded</span>
            )}
            {context && <div className="text-[11px] text-muted-foreground">{context}</div>}
            {uncertainty && (
              <div className="font-mono text-[11px] text-muted-foreground">{uncertainty}</div>
            )}
          </TableCell>
        </>
      ) : (
        <TableCell colSpan={3} className="pt-3 text-muted-foreground">
          No hosted catalog gives a position.
        </TableCell>
      )}
      <TableCell className="pt-3 pr-4">
        {row.chosen ? (
          <div className="flex flex-col items-start gap-1">
            <code className="font-mono text-[13px]">{row.chosen.candidate.matched_identifier}</code>
            <span className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
              Chosen from {row.chosen.from.candidates.length}
              <button
                type="button"
                disabled={busy}
                onClick={() => onUndoChoice(row)}
                className="inline-flex items-center gap-0.5 text-nebula-soft underline-offset-3 hover:text-foreground hover:underline disabled:opacity-50"
              >
                <Undo2Icon className="size-3" />
                Change
              </button>
            </span>
          </div>
        ) : r.method === "identifier" ? (
          <div className="flex flex-col items-start gap-1">
            <code className="font-mono text-[13px]">{r.matched_identifier}</code>
            <span className="text-[11px] text-muted-foreground">
              {MATCH_LABELS[r.match]} · {formatConfidence(r.confidence)} ·{" "}
              {catalogShortName(r.source_catalog, catalogs)}
            </span>
          </div>
        ) : (
          <span className="text-[13px] text-muted-foreground">Object id</span>
        )}
      </TableCell>
    </>
  );
}

/** Short forms of nameMatchLabel, for the table. */
const MATCH_LABELS = {
  name: "Name",
  name_variant: "Spelling",
  alias: "Identifier",
  loose: "Name without punctuation",
} as const;

function CandidatesRow({
  row,
  entry,
  busy,
  choosing,
  onChoose,
}: {
  row: Row;
  entry: AmbiguousEntry;
  busy: boolean;
  choosing: Choosing | null;
  onChoose: (row: Row, candidate: Candidate) => void;
}) {
  const pending = choosing !== null && choosing.error === undefined ? choosing.candidate : null;
  return (
    <TableRow className="bg-muted/30 hover:bg-muted/30">
      <TableCell colSpan={COLUMN_COUNT} className="px-4 py-3 whitespace-normal">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            Choose the object line {row.line} means. The API lists the candidates rather than guess.
          </p>
          {choosing?.error && <p className="text-sm text-destructive">{choosing.error}</p>}
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {entry.candidates.map((c) => (
              <li
                key={c.id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3 py-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <ObjectLink object={c} newTab />
                  <TypeBadge type={c.object_type} className="h-5 shrink-0 text-[11px]" />
                </div>
                <p className="text-xs text-muted-foreground">
                  Matched{" "}
                  <span className="font-mono text-foreground/85">{c.matched_identifier}</span>,{" "}
                  {nameMatchLabel(c.match)}. Confidence {formatConfidence(c.confidence)}.
                </p>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={busy || pending !== null}
                  onClick={() => onChoose(row, c)}
                  className="self-start"
                >
                  {pending === c.id && <LoaderCircleIcon className="animate-spin" />}
                  Use this one
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </TableCell>
    </TableRow>
  );
}
