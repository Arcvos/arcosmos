import { useEffect, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { pathSegment } from "#/components/apps/ApiCallsSheet";
import type { planetPapers } from "#/server/habitable-zone";
import { planetPapers as fetchPapers } from "#/server/habitable-zone";

export type PapersAnswer = Awaited<ReturnType<typeof planetPapers>>;

export type PapersState =
  | { status: "pending" }
  | { status: "done"; answer: PapersAnswer }
  | { status: "error"; message: string };

/** Answers already had, by planet and host, for the page's life: whole ones, not errors. */
const kept = new Map<string, PapersAnswer>();

/**
 * A picked planet's papers, asked for once it's picked: the planet's and its star's
 * records, which name the paper behind each of the archive's values. Picking one again
 * asks for nothing, unless the API answered with an error.
 */
export function usePapers(planet: string | null, host: string | null) {
  const key = planet ? `${planet}:${host ?? ""}` : null;
  const [state, setState] = useState<{ key: string; state: PapersState } | null>(null);

  useEffect(() => {
    if (!planet || !key) return;
    const known = kept.get(key);
    if (known) {
      setState({ key, state: { status: "done", answer: known } });
      return;
    }
    let cancelled = false;
    setState({ key, state: { status: "pending" } });
    fetchPapers({ data: { planet, host } })
      .then((answer) => {
        const failed = "error" in answer.planet || (answer.host && "error" in answer.host);
        if (!failed) kept.set(key, answer);
        if (!cancelled) setState({ key, state: { status: "done", answer } });
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!cancelled) {
          setState({
            key,
            state: { status: "error", message: "The app couldn't reach the Arcosmos API." },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [key, planet, host]);

  const current = state && state.key === key ? state.state : null;
  const calls: ApiCall[] =
    current?.status === "done" && planet
      ? [
          {
            label: "Picked planet",
            path: `/objects/${pathSegment(planet)}`,
            body: current.answer.planet,
          },
          ...(host && current.answer.host
            ? [
                {
                  label: "Its star",
                  path: `/objects/${pathSegment(host)}`,
                  body: current.answer.host,
                },
              ]
            : []),
        ]
      : [];
  return { papers: current, calls };
}
