import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CableIcon, KeyRoundIcon, RotateCwIcon, TrashIcon, UnplugIcon } from "lucide-react";
import type { ApiKey, ApiKeyUsage } from "api/rpc";
import { cn } from "cn";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, IconTile } from "#/components/ui/card";
import { clientHost } from "#/lib/oauth-request";
import { getApiKey, revokeApiKey } from "#/server/api-keys";
import { WELL } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";

type Usage =
  | { state: "loading" }
  | { state: "ready"; usage: ApiKeyUsage }
  | { state: "error"; message: string };

const UNREACHABLE = "The Arcosmos API couldn't be reached. It may be restarting.";

/**
 * One of the account's keys: its name and prefix, how much it has been used, and revoking
 * it. Usage by day, route and key is on the account page. The key itself isn't here: the
 * API shows it once, when it is created.
 *
 * A connection (an app the person allowed, `connection` set) is a key too, which its app
 * never sees: it shows the app's name and where it's published instead of a prefix, and
 * revoking it disconnects the app.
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
  const connection = apiKey.connection;
  const Icon = connection ? CableIcon : KeyRoundIcon;
  const host = connection ? clientHost(connection.client_id) : null;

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
      className={cn("gap-5", revoked && "opacity-75", fresh && "border-nebula ring-1 ring-nebula")}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <IconTile>
            <Icon />
          </IconTile>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="flex flex-wrap items-center gap-2 text-md font-semibold">
              <span className="truncate">
                {apiKey.name ?? (connection ? "Unnamed app" : "Unnamed key")}
              </span>
              {fresh && <Badge variant="main">New</Badge>}
              {revoked && (
                <Badge variant="outline">{connection ? "Disconnected" : "Revoked"}</Badge>
              )}
            </h3>
            <p className="text-xs text-muted-foreground">
              {connection ? (
                <>
                  {host ?? "Registered itself"} · Connected <LocalTime iso={apiKey.created_at} />
                </>
              ) : (
                <>
                  <span className="font-mono">{apiKey.prefix}…</span> · Created{" "}
                  <LocalTime iso={apiKey.created_at} />
                </>
              )}
              {apiKey.revoked_at && (
                <>
                  {" "}
                  · {connection ? "Disconnected" : "Revoked"} <LocalTime iso={apiKey.revoked_at} />
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="quiet" size="sm" onClick={refresh} disabled={usage.state === "loading"}>
            <RotateCwIcon className={cn(usage.state === "loading" && "animate-spin")} />
            Refresh
          </Button>
          {!revoked && (
            <RevokeButton id={id} connection={connection !== null} onRevoked={onChange} />
          )}
        </div>
      </header>

      {usage.state === "error" ? (
        <Message inset tone="error" title="Usage couldn't be loaded">
          <p>{usage.message}</p>
        </Message>
      ) : (
        <UsageView usage={usage.state === "ready" ? usage.usage : null} />
      )}
    </Card>
  );
}

function UsageView({ usage }: { usage: ApiKeyUsage | null }) {
  return (
    <dl className={cn(WELL, "grid grid-cols-3 gap-3 px-4 py-3")}>
      <Stat label="Requests" value={usage ? usage.requests.toLocaleString() : "…"} />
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
  );
}

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-md font-semibold tabular-nums" title={title}>
        {value}
      </dd>
    </div>
  );
}

/** Revokes the key, or disconnects the app, after a second click. */
function RevokeButton({
  id,
  connection,
  onRevoked,
}: {
  id: string;
  connection: boolean;
  onRevoked: () => void;
}) {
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
          variant="quiet"
          size="sm"
          className="hover:text-destructive"
          onClick={() => setStep("confirm")}
        >
          {connection ? <UnplugIcon /> : <TrashIcon />}
          {connection ? "Disconnect" : "Revoke"}
        </Button>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <Button
        variant="quiet"
        size="sm"
        onClick={() => setStep("idle")}
        disabled={step === "revoking"}
      >
        Cancel
      </Button>
      <Button variant="danger" size="sm" onClick={revoke} disabled={step === "revoking"}>
        {connection
          ? step === "revoking"
            ? "Disconnecting…"
            : "Disconnect now"
          : step === "revoking"
            ? "Revoking…"
            : "Revoke for good"}
      </Button>
    </span>
  );
}

// Keys are rendered on the server too, which knows neither the reader's locale nor their
// time zone. Dates rendered then (LocalTime) show in UTC, and switch to local time once
// the page has hydrated, so the two renders match. Usage loads in the browser only, so
// it uses local time straight away.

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
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function formatDateTime(iso: string) {
  return dateTimeFormat.format(new Date(iso));
}

function formatDate(iso: string) {
  return dateFormat.format(new Date(iso));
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
