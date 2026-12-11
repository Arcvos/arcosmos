import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { CableIcon, CircleAlertIcon, LoaderCircleIcon, ShieldCheckIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { authClient } from "#/lib/auth-client";
import {
  clientHost,
  connectRequestOf,
  returnsTo,
  withRequest,
  type ConnectRequest,
} from "#/lib/oauth-request";

// The page that asks someone signed in whether to allow an app to use Arcosmos as them: an
// MCP client connecting to the API's /mcp (api/src/oauth.ts). The API sends the browser here
// (through routes/oauth/consent.ts) with the app's signed request, once per app: allowed, the
// app connects without asking again until the person disconnects it on /api-keys.
//
// Allowing or denying sends the request back to the API, which checks its signature, and
// answers with where the browser goes next: back to the app, with a code or with a refusal.

interface ConnectSearch {
  /** The app's signed request (lib/oauth-request.ts). */
  oauth?: string;
}

export const Route = createFileRoute("/connect")({
  validateSearch: (search: Record<string, unknown>): ConnectSearch => ({
    oauth: typeof search.oauth === "string" ? search.oauth : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Connect an app | Arcosmos" },
      {
        name: "description",
        content: "Allow an app to use Arcosmos with your account, or don't.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ConnectPage,
});

/** What each scope an app may ask for allows, in words. */
const SCOPES: Record<string, string> = {
  "data:read":
    "Read Arcosmos data for you: objects, systems, searches and catalog records. Its requests count toward your account's monthly quota, as a key's do.",
  offline_access: "Stay connected until you disconnect it, under API keys.",
};

function ConnectPage() {
  const { oauth } = Route.useSearch();
  const request = connectRequestOf(oauth);

  return (
    <main className="relative isolate flex min-h-svh items-center pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />
      <div className="gutter mx-auto flex w-full max-w-md flex-col gap-6 pt-12">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-none font-black font-stretch-125% uppercase">
            Connect an app
          </h1>
        </div>
        {request ? (
          <Consent request={request} />
        ) : (
          <Alert>
            <CircleAlertIcon />
            <AlertTitle>No app is asking to connect</AlertTitle>
            <AlertDescription>
              This page opens when an app, such as an AI assistant using the{" "}
              <Link to="/docs/guides/mcp" className="underline underline-offset-4">
                MCP server
              </Link>
              , asks to use Arcosmos with your account. Start connecting from the app.
            </AlertDescription>
          </Alert>
        )}
      </div>
    </main>
  );
}

/** An app's public details, as it registered them or publishes them. */
interface PublicClient {
  client_id: string;
  client_name?: string | null;
  client_uri?: string | null;
}

type Client =
  | { state: "loading" }
  | { state: "ready"; client: PublicClient }
  | { state: "error"; message: string };

type Answer =
  | { state: "idle" }
  | { state: "sending"; accept: boolean }
  | { state: "error"; message: string };

function Consent({ request }: { request: ConnectRequest }) {
  const { data: session, isPending } = authClient.useSession();
  const [client, setClient] = useState<Client>({ state: "loading" });
  const [answer, setAnswer] = useState<Answer>({ state: "idle" });
  const signedIn = Boolean(session);

  // The app's name, which only someone signed in may read.
  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    authClient
      .$fetch<PublicClient>("/oauth2/public-client", { query: { client_id: request.clientId } })
      .then(({ data, error }) => {
        if (!current) return;
        if (data) setClient({ state: "ready", client: data });
        else
          setClient({
            state: "error",
            message:
              error?.status === 404
                ? "Arcosmos doesn't know this app. Start connecting again from the app."
                : "The app's details couldn't be loaded.",
          });
      })
      .catch(() => current && setClient({ state: "error", message: UNREACHABLE }));
    return () => {
      current = false;
    };
  }, [signedIn, request.clientId]);

  async function respond(accept: boolean) {
    setAnswer({ state: "sending", accept });
    try {
      const { data, error } = await authClient.$fetch<{ redirect: boolean; url: string }>(
        "/oauth2/consent",
        { method: "POST", body: { accept, oauth_query: request.query } },
      );
      if (data?.url) {
        // Back to the app, with a code or with the refusal. Kept "sending" while it leaves.
        window.location.assign(data.url);
        return;
      }
      setAnswer({ state: "error", message: consentError(error) });
    } catch {
      setAnswer({ state: "error", message: UNREACHABLE });
    }
  }

  if (isPending) {
    return (
      <Card className="items-center px-5 py-10">
        <LoaderCircleIcon className="size-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }
  if (!session) {
    return (
      <Card className="gap-4 px-5 py-5 text-sm">
        <p>Sign in first. You'll come back here to choose whether to allow the app.</p>
        <Button asChild size="lg">
          {/* The signed request, which a typed link would encode as the router writes it. */}
          <a href={withRequest("/sign-in", request.query)}>Sign in</a>
        </Button>
      </Card>
    );
  }

  const name = client.state === "ready" ? client.client.client_name?.trim() || null : null;
  const publisher = clientHost(request.clientId);
  const destination = returnsTo(request.redirectUri);
  const expired = request.expiresAt !== null && request.expiresAt.getTime() < Date.now();
  const sending = answer.state === "sending";

  return (
    <Card className="gap-5 px-5 py-5 text-sm">
      <header className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-nebula-soft">
          <CableIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-medium break-words">
            {client.state === "loading"
              ? "Loading the app…"
              : `${name ?? "An app"} wants to use Arcosmos as you`}
          </h2>
          <p className="text-muted-foreground">
            Signed in as <span className="text-foreground">{session.user.name}</span>{" "}
            <span className="break-all">({session.user.email})</span>
          </p>
        </div>
      </header>

      {client.state === "error" && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Something's wrong with this request</AlertTitle>
          <AlertDescription>{client.message}</AlertDescription>
        </Alert>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-border bg-background/40 p-3">
        <dt className="text-muted-foreground">Published by</dt>
        <dd className="min-w-0 break-words">
          {publisher ?? (
            <>
              Unknown.{" "}
              <span className="text-muted-foreground">
                The app registered itself, so Arcosmos can't confirm its name.
              </span>
            </>
          )}
        </dd>
        <dt className="text-muted-foreground">Sends you back to</dt>
        <dd className="min-w-0 break-words">{destination ?? "Unknown"}</dd>
      </dl>

      <div className="flex flex-col gap-2">
        <h3 className="font-medium">If you allow it, it may</h3>
        <ul className="flex flex-col gap-2">
          {request.scopes.map((scope) => (
            <li key={scope} className="flex gap-2">
              <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-nebula-soft" />
              <span>{SCOPES[scope] ?? scope}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Allow it only if you just started connecting it. It never sees your GitHub or Google
        account, nor your API keys. You can disconnect it at any time under{" "}
        <Link to="/api-keys" className="underline underline-offset-4 hover:text-foreground">
          API keys
        </Link>
        .
      </p>

      {expired ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>This request has expired</AlertTitle>
          <AlertDescription>Start connecting again from the app.</AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="lg"
              disabled={sending}
              onClick={() => void respond(false)}
            >
              {sending && !answer.accept && <LoaderCircleIcon className="animate-spin" />}
              Don't allow
            </Button>
            <Button
              size="lg"
              disabled={sending || client.state !== "ready"}
              onClick={() => void respond(true)}
            >
              {sending && answer.accept && <LoaderCircleIcon className="animate-spin" />}
              Allow
            </Button>
          </div>
          {answer.state === "error" && (
            <p role="alert" className="text-destructive">
              {answer.message}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

const UNREACHABLE = "Arcosmos couldn't be reached. Try again in a moment.";

/** What went wrong with an answer, from the API's OAuth error. */
function consentError(error: { status: number; message?: string; error?: string } | null): string {
  if (error?.error === "invalid_signature") {
    return "This request has expired. Start connecting again from the app.";
  }
  if (error?.status === 401) return "You've been signed out. Sign in and start again from the app.";
  return error?.message ?? "Your answer didn't go through. Try again.";
}
