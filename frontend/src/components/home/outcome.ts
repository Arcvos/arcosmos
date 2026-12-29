// What the API answered the home page's request box, read from its status and its body. Every
// status is a real answer the box shows, so an unexpected one is shown too, never thrown.
import type { Candidate, Suggestion } from "api/rpc";

/** The longest name the box takes. */
export const MAX_NAME = 200;

/** An answer as it came over the wire (server/try-request.ts). */
export interface RawAnswer {
  status: number;
  /** The Retry-After header: seconds, on a 429. */
  retryAfter: string | null;
  body: string;
}

export type Outcome =
  | { kind: "found"; name: string }
  | { kind: "ambiguous"; candidates: Candidate[] }
  | { kind: "unknown"; suggestions: Suggestion[] }
  | { kind: "limited"; seconds: number | null }
  | { kind: "invalid"; message: string }
  /** The API answered, with something it couldn't do. */
  | { kind: "failed"; message: string };

export interface Answer {
  status: number;
  outcome: Outcome;
  /** The body, parsed; null where it isn't JSON. */
  json: unknown;
  /** The body as it came. */
  text: string;
}

const REASONS: Record<number, string> = {
  200: "OK",
  300: "Multiple Choices",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

/** A status in HTTP's words: "Not Found". */
export function reasonOf(status: number) {
  return REASONS[status] ?? "";
}

/** How large a body is, as a reader would say it: "35 KB". */
export function sizeOf(text: string) {
  const bytes = new TextEncoder().encode(text).length;
  return bytes < 1000 ? `${bytes} bytes` : `${Math.round(bytes / 1000)} KB`;
}

interface ErrorBody {
  message?: string;
  details?: { candidates?: Candidate[]; suggestions?: Suggestion[] };
}

function outcomeOf(status: number, retryAfter: string | null, json: unknown): Outcome {
  const { data, error } = (json ?? {}) as {
    data?: { canonical_name?: string };
    error?: ErrorBody;
  };
  if (status === 200 && data?.canonical_name) return { kind: "found", name: data.canonical_name };
  if (status === 300 && error?.details?.candidates) {
    return { kind: "ambiguous", candidates: error.details.candidates };
  }
  if (status === 404 && error) {
    return { kind: "unknown", suggestions: error.details?.suggestions ?? [] };
  }
  if (status === 429) {
    const seconds = Number(retryAfter);
    return { kind: "limited", seconds: retryAfter && seconds > 0 ? seconds : null };
  }
  const message = error?.message ?? "Its answer wasn't one this page knows how to read.";
  return { kind: status === 400 ? "invalid" : "failed", message };
}

export function readAnswer({ status, retryAfter, body }: RawAnswer): Answer {
  let json: unknown = null;
  try {
    json = JSON.parse(body);
  } catch {
    // Not JSON: a gateway's own page. Its text is shown as it came.
  }
  return { status, outcome: outcomeOf(status, retryAfter, json), json, text: body };
}
