import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ListChecksIcon, LocateFixedIcon, SplitIcon } from "lucide-react";
import type { Candidate, CatalogInfo } from "api/rpc";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { AppShell, FeatureCards, type Feature } from "#/components/apps/AppLayout";
import { ExampleLists, ListForm, type ExampleList } from "#/components/apps/resolve/ListForm";
import { ResultsView, type Choosing } from "#/components/apps/resolve/ResultsView";
import { chunk, MAX_LINES, parseList, type ListLine } from "#/components/apps/resolve/list";
import type { BatchError, Row } from "#/components/apps/resolve/types";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";
import { BATCH_SIZE, resolveBatch } from "#/server/resolve";

const EXAMPLES: ExampleList[] = [
  {
    label: "Nearby stars",
    shows: "Some of the Sun's nearest neighbours",
    names: [
      "Proxima Centauri",
      "alf Cen A",
      "alf Cen B",
      "Barnard's Star",
      "Wolf 359",
      "Teegarden's Star",
      "Sirius A",
      "Sirius B",
      "Ross 154",
      "Ross 248",
      "eps Eri",
      "Lacaille 9352",
      "Ross 128",
    ],
  },
  {
    label: "Planet hosts",
    shows: "Stars with known planets",
    names: [
      "TRAPPIST-1",
      "51 Peg",
      "HD 209458",
      "Kepler-16",
      "Gliese 581",
      "HR 8799",
      "Kepler-452",
      "K2-18",
      "LHS 1140",
      "WASP-12",
      "55 Cnc",
      "Kepler-186",
    ],
  },
  {
    label: "Catalog designations",
    shows: "HD, HIP, GJ, 2MASS and Gaia designations",
    names: [
      "HD 10700",
      "HIP 8102",
      "GJ 699",
      "GJ 551",
      "Gaia DR3 5853498713190525696",
      "2MASS J14294291-6240465",
      "HD 48915",
      "HIP 32349",
    ],
  },
  {
    label: "Exoplanets",
    shows: "Planets from the NASA Exoplanet Archive",
    names: [
      "Proxima Cen b",
      "TRAPPIST-1 e",
      "51 Peg b",
      "HD 209458 b",
      "Kepler-452 b",
      "K2-18 b",
      "LHS 1140 b",
      "WASP-12 b",
      "55 Cnc e",
      "Kepler-186 f",
      "HR 8799 b",
      "Kepler-16 b",
    ],
  },
  {
    label: "A messy list",
    shows: "Spellings, a designation that fits several objects, and a name that matches nothing",
    names: [
      "alpha Cen A",
      "proxima cen",
      "HD209458b",
      "Fomalhaut b",
      "M31",
      "Betelgeuse",
      "Sgr A*",
      "Pleiades",
      "TRAPPIST-1 e",
      "1",
      "Planet Nine",
    ],
  },
];

const FEATURES: Feature[] = [
  {
    icon: ListChecksIcon,
    title: "Every line accounted for",
    text: "Each line comes back in place with its own status: resolved, ambiguous, not found or invalid. Nothing is dropped or reordered.",
  },
  {
    icon: SplitIcon,
    title: "Ambiguity shown, not guessed",
    text: "When a name fits several objects equally well, you see the candidates and choose. The API never picks one silently.",
  },
  {
    icon: LocateFixedIcon,
    title: "Positions with provenance",
    text: "Coordinates as published, with their frame, epoch, error ellipse and catalog. Download them as CSV or JSON, or paste them into a spreadsheet.",
  },
];

/** Shown for lines whose batch never reached the API. */
const UNREACHABLE: BatchError = {
  code: "unreachable",
  message: "The resolver couldn't reach the Arcosmos API. It may be restarting.",
};

export const Route = createFileRoute("/apps/resolve")({
  head: () =>
    appHead("/apps/resolve", {
      title: "Batch star name resolver: names to RA/Dec coordinates | Arcosmos",
      description:
        "Paste a list of up to 500 star, exoplanet and galaxy names or catalog designations, and get each one's coordinates (RA and Dec), canonical name and id back, with how it matched, ready to export as CSV or JSON.",
      canonical: siteUrl("/apps/resolve"),
    }),
  component: ResolvePage,
});

/** What a run of the list came to so far. */
interface Run {
  rows: Row[];
  calls: ApiCall[];
  catalogs: CatalogInfo[];
  origin: string | null;
  generatedAt: string;
}

interface BatchOutcome {
  rows: Row[];
  call: ApiCall | null;
  catalogs: CatalogInfo[];
  origin: string | null;
}

/** Resolves one batch of lines (at most BATCH_SIZE) with one API call. Never throws. */
async function sendBatch(lines: ListLine[], label: string): Promise<BatchOutcome> {
  const identifiers = lines.map((l) => l.query);
  try {
    const { origin, body } = await resolveBatch({ data: identifiers });
    const call: ApiCall = {
      label,
      method: "POST",
      path: "/objects/resolve",
      request: { identifiers },
      body,
    };
    if ("error" in body) {
      return {
        origin,
        call,
        catalogs: [],
        rows: lines.map((l) => ({ ...l, entry: null, error: body.error })),
      };
    }
    return {
      origin,
      call,
      catalogs: body.metadata.catalogs,
      rows: lines.map((l, i) => ({ ...l, entry: body.data[i] })),
    };
  } catch (error) {
    console.error(error);
    return {
      origin: null,
      call: null,
      catalogs: [],
      rows: lines.map((l) => ({ ...l, entry: null, error: UNREACHABLE })),
    };
  }
}

/** `a` and any catalogs of `b` it lacks, by id. */
function mergeCatalogs(a: CatalogInfo[], b: CatalogInfo[]) {
  const ids = new Set(a.map((c) => c.id));
  return [...a, ...b.filter((c) => !ids.has(c.id))].sort((x, y) => x.id.localeCompare(y.id));
}

/** `run` with `outcome`'s rows put in place of those on the same lines. */
function withOutcome(run: Run, outcome: BatchOutcome, rows: (prev: Row[]) => Row[]): Run {
  return {
    rows: rows(run.rows),
    calls: outcome.call
      ? [...run.calls.filter((c) => c.label !== outcome.call!.label), outcome.call]
      : run.calls,
    catalogs: mergeCatalogs(run.catalogs, outcome.catalogs),
    origin: outcome.origin ?? run.origin,
    generatedAt: run.generatedAt,
  };
}

function replaceLines(prev: Row[], next: Row[]) {
  const byLine = new Map(next.map((r) => [r.line, r]));
  return prev.map((r) => byLine.get(r.line) ?? r);
}

function ResolvePage() {
  const [text, setText] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [choosing, setChoosing] = useState<ReadonlyMap<number, Choosing>>(new Map());
  // Each run's number. A run's late results are dropped once a newer one has started.
  const current = useRef(0);
  const busy = progress !== null;

  /** Notes a line's choice being made or failed, or (null) done. */
  function setChoice(line: number, choice: Choosing | null) {
    setChoosing((prev) => {
      const next = new Map(prev);
      if (choice) next.set(line, choice);
      else next.delete(line);
      return next;
    });
  }

  /** Sends `lines` in batches, adding each batch's rows as it returns. */
  async function sendAll(lines: ListLine[], labelOf: (i: number) => string, start: Run) {
    const id = current.current;
    let state = start;
    setProgress({ done: 0, total: lines.length });
    for (const [i, group] of chunk(lines, BATCH_SIZE).entries()) {
      const outcome = await sendBatch(group, labelOf(i));
      if (current.current !== id) return;
      state = withOutcome(state, outcome, (prev) =>
        start.rows.length ? replaceLines(prev, outcome.rows) : [...prev, ...outcome.rows],
      );
      setRun(state);
      setProgress({ done: Math.min((i + 1) * BATCH_SIZE, lines.length), total: lines.length });
    }
    setProgress(null);
  }

  function resolve(list: string) {
    const lines = parseList(list);
    if (lines.length === 0 || lines.length > MAX_LINES) return;
    current.current++;
    setRun(null);
    setChoosing(new Map());
    const batches = Math.ceil(lines.length / BATCH_SIZE);
    void sendAll(lines, (i) => (batches === 1 ? "Resolve" : `Batch ${i + 1}`), {
      rows: [],
      calls: [],
      catalogs: [],
      origin: null,
      generatedAt: new Date().toISOString(),
    });
  }

  function retry() {
    // A choice on its way waits first: retrying starts a new run, which would drop its answer.
    if (!run || busy || [...choosing.values()].some((c) => c.error === undefined)) return;
    const failed = run.rows.filter((r) => r.error).map(({ line, query }) => ({ line, query }));
    if (failed.length === 0) return;
    current.current++;
    void sendAll(failed, (i) => `Retry ${i + 1}`, run);
  }

  async function choose(row: Row, candidate: Candidate) {
    if (!run || busy || row.entry?.status !== "ambiguous") return;
    const from = row.entry;
    // One choice a line at a time, so an earlier one's answer can't land over a later one's.
    const last = choosing.get(row.line);
    if (last && last.error === undefined) return;
    const id = current.current;
    setChoice(row.line, { candidate: candidate.id });
    const outcome = await sendBatch(
      [{ line: row.line, query: candidate.id }],
      `Line ${row.line} choice`,
    );
    if (current.current !== id) return;
    const [next] = outcome.rows;
    if (next.entry?.status !== "resolved") {
      const message =
        next.error?.message ??
        (next.entry && "message" in next.entry
          ? next.entry.message
          : "That object didn't resolve.");
      setChoice(row.line, { candidate: candidate.id, error: message });
      return;
    }
    setChoice(row.line, null);
    setRun((prev) =>
      prev
        ? withOutcome(prev, outcome, (rows) =>
            rows.map((r) =>
              r.line === row.line ? { ...r, entry: next.entry, chosen: { from, candidate } } : r,
            ),
          )
        : prev,
    );
  }

  function undoChoice(row: Row) {
    const chosen = row.chosen;
    if (!chosen) return;
    setRun((prev) =>
      prev
        ? {
            ...prev,
            rows: prev.rows.map((r) =>
              r.line === row.line ? { ...r, entry: chosen.from, chosen: undefined } : r,
            ),
            calls: prev.calls.filter((c) => c.label !== `Line ${row.line} choice`),
          }
        : prev,
    );
  }

  function pick(example: ExampleList) {
    const list = example.names.join("\n");
    setText(list);
    resolve(list);
  }

  const compact = run !== null || busy;

  return (
    <AppShell
      title="Batch Name Resolver"
      intro={`Paste a target list, one name or designation per line. Arcosmos resolves each line to one object and gives back its canonical name, id and position, with how it matched. Up to ${MAX_LINES} lines at a time.`}
      compact={compact}
      pending={false}
      input={
        <>
          <ListForm
            text={text}
            onTextChange={setText}
            onSubmit={() => resolve(text)}
            pending={busy}
            compact={compact}
          />
          {!compact && <ExampleLists examples={EXAMPLES} onPick={pick} disabled={busy} />}
        </>
      }
    >
      <div className="flex flex-col gap-6">
        {progress && <Progress {...progress} />}
        {run ? (
          <ResultsView
            rows={run.rows}
            catalogs={run.catalogs}
            calls={run.calls}
            origin={run.origin}
            generatedAt={run.generatedAt}
            busy={busy}
            choosing={choosing}
            onChoose={choose}
            onUndoChoice={undoChoice}
            onRetry={retry}
          />
        ) : (
          !busy && <FeatureCards features={FEATURES} />
        )}
      </div>
    </AppShell>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div role="status" className="mx-auto flex w-full max-w-3xl flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        Resolving {total} {total === 1 ? "line" : "lines"}… {done > 0 && `${done} done`}
      </p>
      <div className="h-1 overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full animate-pulse rounded-full bg-nebula transition-[width]"
          style={{ width: `${Math.max(done / total, 0.06) * 100}%` }}
        />
      </div>
    </div>
  );
}
