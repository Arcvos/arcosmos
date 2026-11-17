// The shapes the batch resolver renders, taken from what its server function returns,
// which is what POST /objects/resolve declares (AppType). Only Row is the app's own.
import type { Candidate } from "api/rpc";
import type { resolveBatch } from "#/server/resolve";

/** A body without its error variants. */
type Ok<T> = Exclude<T, { error: unknown }>;

export type BatchResult = Awaited<ReturnType<typeof resolveBatch>>;
export type ResolveBody = Ok<BatchResult["body"]>;
export type ResolveEntry = ResolveBody["data"][number];
export type ResolvedEntry = Extract<ResolveEntry, { status: "resolved" }>;
export type AmbiguousEntry = Extract<ResolveEntry, { status: "ambiguous" }>;
export type Position = NonNullable<ResolvedEntry["position"]>;

/** Why a batch got no entries: the API's error, or the API couldn't be reached at all. */
export interface BatchError {
  code: string;
  message: string;
}

/** One line of the pasted list, and what came of it. */
export interface Row {
  /** The line it was on, from 1. Blank lines are skipped, so numbers can jump. */
  line: number;
  /** The line as sent, trimmed. */
  query: string;
  /** What the API returned for it; null when its batch failed (see `error`). */
  entry: ResolveEntry | null;
  error?: BatchError;
  /** Set when the reader chose one of an ambiguous line's candidates. */
  chosen?: { from: AmbiguousEntry; candidate: Candidate };
}

/** How a row is filed in the summary and the export. */
export type RowStatus = ResolveEntry["status"] | "error";

export function rowStatus(row: Row): RowStatus {
  return row.entry?.status ?? "error";
}
