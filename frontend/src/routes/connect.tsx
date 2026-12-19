import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { CableIcon, LoaderCircleIcon, ShieldCheckIcon } from "lucide-react";
import { cn } from "cn";
import { ContentPage, PageHeading } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Card, IconTile } from "#/components/ui/card";
import { FINE_PRINT } from "#/components/ui/facts";
import { LINK, WELL } from "#/components/ui/looks";
import { Message } from "#/components/ui/message";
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
    <ContentPage width="narrow">
      <div className="flex flex-col gap-6">
        <PageHeading title="Connect an app" align="center" />
        {request ? (
          <Consent request={request} />
        ) : (
          <Message title="No app is asking to connect">
            <p>
              This page opens when an app, such as an AI assistant using the{" "}
              <Link to="/docs/guides/mcp" className={LINK}>
                MCP server
              </Link>
              , asks to use Arcosmos with your account. Start connecting from the app.
            </p>
          </Message>
        )}
      </div>
    </ContentPage>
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
      <Card className="items-center">
        <LoaderCircleIcon className="size-5 animate-spin text-muted-foreground" />
      </Card>
    );
  }
  if (!session) {
    return (
      <Card>
        <p>Sign in first. You'll come back here to choose whether to allow the app.</p>
        <Button variant="main" asChild size="lg">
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
    <Card className="gap-5">
      <header className="flex items-start gap-3">
        <IconTile>
          <CableIcon />
        </IconTile>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-md font-semibold break-words">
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
        <Message inset tone="error" title="Something's wrong with this request">
          <p>{client.message}</p>
        </Message>
      )}

      <dl className={cn(WELL, "grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-4")}>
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
        <h3 className="font-semibold">If you allow it, it may</h3>
        <ul className="flex flex-col gap-2">
          {request.scopes.map((scope) => (
            <li key={scope} className="flex gap-2">
              <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-nebula-soft" />
              <span>{SCOPES[scope] ?? scope}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className={FINE_PRINT}>
        Allow it only if you just started connecting it. It never sees your GitHub or Google
        account, nor your API keys. You can disconnect it at any time under{" "}
        <Link to="/api-keys" className={LINK}>
          API keys
        </Link>
        .
      </p>

      {expired ? (
        <Message inset tone="error" title="This request has expired">
          <p>Start connecting again from the app.</p>
        </Message>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="plain"
              size="lg"
              disabled={sending}
              onClick={() => void respond(false)}
            >
              {sending && !answer.accept && <LoaderCircleIcon className="animate-spin" />}
              Don't allow
            </Button>
            <Button
              variant="main"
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
