import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  ChevronDownIcon,
  CircleAlertIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  RotateCwIcon,
  TrashIcon,
} from "lucide-react";
import type { ApiKey, ApiKeyUsage, ApiRequest } from "api/rpc";
import { cn } from "cn";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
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
import { getApiKey, listApiKeyRequests, revokeApiKey } from "#/server/api-keys";

type Usage =
  | { state: "loading" }
  | { state: "ready"; usage: ApiKeyUsage }
  | { state: "error"; message: string };

const UNREACHABLE = "The Arcosmos API couldn't be reached. It may be restarting.";

/**
 * One of the account's keys: its name and prefix, what it has been used for, and revoking
 * it. The key itself isn't here: the API shows it once, when it is created.
 */
export function KeyCard({
  apiKey,
  fresh,
  onChange,
}: {
  apiKey: ApiKey;
  fresh: boolean;
  /** Called once the key is revoked, to reload the list. */
  onChange: () => void;
}) {
  const [usage, setUsage] = useState<Usage>({ state: "loading" });
  const [reloads, setReloads] = useState(0);
  const { id } = apiKey;
  const revoked = apiKey.revoked_at !== null;

  useEffect(() => {
    let current = true;
    setUsage((u) => (u.state === "ready" ? u : { state: "loading" }));
    getApiKey({ data: { id } })
      .then((body) => {
        if (!current) return;
        if ("error" in body) setUsage({ state: "error", message: body.error.message });
        else setUsage({ state: "ready", usage: body.data.usage });
      })
      .catch(() => current && setUsage({ state: "error", message: UNREACHABLE }));
    return () => {
      current = false;
    };
  }, [id, reloads]);

  const refresh = useCallback(() => setReloads((n) => n + 1), []);

  return (
    <Card
      className={cn(
        "gap-5 px-5 py-5",
        revoked && "opacity-75",
        fresh &&
          "ring-2 ring-nebula bg-[radial-gradient(90%_60%_at_100%_0%,color-mix(in_oklab,var(--color-nebula)_18%,transparent),transparent_70%)]",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
            <KeyRoundIcon className="size-4.5" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="flex flex-wrap items-center gap-2 text-base font-medium">
              <span className="truncate">{apiKey.name ?? "Unnamed key"}</span>
              {fresh && (
                <Badge variant="secondary" className="text-nebula-soft">
                  New
                </Badge>
              )}
              {revoked && <Badge variant="outline">Revoked</Badge>}
            </h3>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{apiKey.prefix}…</span> · Created{" "}
              <LocalTime iso={apiKey.created_at} />
              {apiKey.revoked_at && (
                <>
                  {" "}
                  · Revoked <LocalTime iso={apiKey.revoked_at} />
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={refresh} disabled={usage.state === "loading"}>
            <RotateCwIcon
              data-icon="inline-start"
              className={cn(usage.state === "loading" && "animate-spin")}
            />
            Refresh
          </Button>
          {!revoked && <RevokeButton id={id} onRevoked={onChange} />}
        </div>
      </header>

      {usage.state === "error" ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Usage couldn't be loaded</AlertTitle>
          <AlertDescription>{usage.message}</AlertDescription>
        </Alert>
      ) : (
        <UsageView usage={usage.state === "ready" ? usage.usage : null} />
      )}

      {usage.state === "ready" && usage.usage.requests > 0 && (
        <RequestLog id={id} total={usage.usage.requests} />
      )}
    </Card>
  );
}

function UsageView({ usage }: { usage: ApiKeyUsage | null }) {
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-background/40 p-3 text-[13px]">
        <Stat label="Requests" value={usage ? usage.requests.toLocaleString() : "…"} mono />
        <Stat
          label="Last request"
          value={usage ? (usage.last_request_at ? formatAgo(usage.last_request_at) : "Never") : "…"}
          title={usage?.last_request_at ? formatDateTime(usage.last_request_at) : undefined}
        />
        <Stat
          label="First request"
          value={
            usage ? (usage.first_request_at ? formatDate(usage.first_request_at) : "Never") : "…"
          }
          title={usage?.first_request_at ? formatDateTime(usage.first_request_at) : undefined}
        />
      </dl>

      {usage && usage.routes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            By route
          </h4>
          <ul className="flex flex-col">
            {usage.routes.map((r) => (
              <li
                key={`${r.method} ${r.route}`}
                className="flex items-center gap-3 border-b border-border/50 py-1.5 last:border-b-0"
              >
                <Method method={r.method} />
                <code className="flex-1 truncate font-mono text-xs text-foreground/90">
                  {r.route}
                </code>
                <span className="font-mono text-xs tabular-nums">
                  {r.requests.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  title,
  mono,
}: {
  label: string;
  value: string;
  title?: string;
  mono?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("truncate font-medium", mono && "font-mono")} title={title}>
        {value}
      </dd>
    </div>
  );
}

interface Log {
  state: "loading" | "ready" | "error";
  requests: ApiRequest[];
  next: string | null;
  message?: string;
}

/** A page of the key's requests, after the ones already shown. */
async function fetchPage(id: string, kept: ApiRequest[], cursor?: string): Promise<Log> {
  try {
    const body = await listApiKeyRequests({ data: { id, cursor } });
    if ("error" in body)
      return { state: "error", requests: kept, next: null, message: body.error.message };
    return {
      state: "ready",
      requests: [...kept, ...body.data],
      next: body.metadata.page.next_cursor,
    };
  } catch {
    return { state: "error", requests: kept, next: null, message: UNREACHABLE };
  }
}

/**
 * The key's requests, newest first, loaded when opened and a page at a time. A refresh
 * that changes the total reloads it from the first page.
 */
function RequestLog({ id, total }: { id: string; total: number }) {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<Log>({ state: "loading", requests: [], next: null });

  useEffect(() => {
    if (!open) return;
    let current = true;
    setLog({ state: "loading", requests: [], next: null });
    void fetchPage(id, []).then((page) => current && setLog(page));
    return () => {
      current = false;
    };
  }, [open, total, id]);

  async function more(cursor: string) {
    setLog({ ...log, state: "loading" });
    setLog(await fetchPage(id, log.requests, cursor));
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 self-start text-nebula-soft"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <ChevronDownIcon
          data-icon="inline-start"
          className={cn("transition-transform", !open && "-rotate-90")}
        />
        Requests made with this key
      </Button>

      {open && (
        <div className="flex flex-col gap-2">
          {log.requests.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="px-3">When</TableHead>
                    <TableHead className="px-3">Request</TableHead>
                    <TableHead className="px-3 text-right">Status</TableHead>
                    <TableHead className="px-3 text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {log.requests.map((r, i) => (
                    <TableRow key={`${r.requested_at} ${i}`}>
                      <TableCell
                        className="px-3 whitespace-nowrap text-muted-foreground"
                        title={formatDateTime(r.requested_at)}
                      >
                        {formatTime(r.requested_at)}
                      </TableCell>
                      <TableCell className="max-w-0 px-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <Method method={r.method} />
                          <code className="truncate font-mono text-foreground/90" title={r.path}>
                            {r.path}
                          </code>
                        </span>
                      </TableCell>
                      <TableCell className="px-3 text-right">
                        <StatusCode status={r.status} />
                      </TableCell>
                      <TableCell className="px-3 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums">
                        {r.duration_ms} ms
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {log.state === "loading" && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircleIcon className="size-3.5 animate-spin" />
              Loading requests…
            </p>
          )}
          {log.state === "error" && <p className="text-xs text-destructive">{log.message}</p>}
          {log.state === "ready" && log.next && (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => log.next && more(log.next)}
            >
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Revokes the key after a second click. */
function RevokeButton({ id, onRevoked }: { id: string; onRevoked: () => void }) {
  const [step, setStep] = useState<"idle" | "confirm" | "revoking">("idle");
  const [error, setError] = useState<string | null>(null);

  async function revoke() {
    setStep("revoking");
    setError(null);
    try {
      const body = await revokeApiKey({ data: { id } });
      if (!("error" in body)) {
        onRevoked();
        return;
      }
      setError(body.error.message);
    } catch {
      setError(UNREACHABLE);
    }
    setStep("idle");
  }

  if (step === "idle") {
    return (
      <span className="flex items-center gap-2">
        {error && <span className="text-xs text-destructive">{error}</span>}
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-destructive"
          onClick={() => setStep("confirm")}
        >
          <TrashIcon data-icon="inline-start" />
          Revoke
        </Button>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setStep("idle")}
        disabled={step === "revoking"}
      >
        Cancel
      </Button>
      <Button variant="destructive" size="sm" onClick={revoke} disabled={step === "revoking"}>
        {step === "revoking" ? "Revoking…" : "Revoke for good"}
      </Button>
    </span>
  );
}

function Method({ method }: { method: string }) {
  return (
    <Badge variant="outline" className="h-4.5 shrink-0 px-1.5 font-mono text-[10px]">
      {method}
    </Badge>
  );
}

function StatusCode({ status }: { status: number }) {
  const tone = status >= 500 ? "text-destructive" : status >= 400 ? "text-warm" : "text-cool";
  return <span className={cn("font-mono font-medium tabular-nums", tone)}>{status}</span>;
}

// Keys are rendered on the server too, which knows neither the reader's locale nor their
// time zone. Dates rendered then (LocalTime) show in UTC, and switch to local time once
// the page has hydrated, so the two renders match. Usage and requests load in the
// browser only, so they use local time straight away.

const noSubscription = () => () => {};

/** False on the server and while hydrating, true from then on. */
function useHydrated() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

const utcFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function LocalTime({ iso }: { iso: string }) {
  const hydrated = useHydrated();
  return (
    <time dateTime={iso}>
      {hydrated ? formatDateTime(iso) : `${utcFormat.format(new Date(iso))} UTC`}
    </time>
  );
}

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function formatDateTime(iso: string) {
  return dateTimeFormat.format(new Date(iso));
}

function formatDate(iso: string) {
  return dateFormat.format(new Date(iso));
}

function formatTime(iso: string) {
  return timeFormat.format(new Date(iso));
}

function formatAgo(iso: string) {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
