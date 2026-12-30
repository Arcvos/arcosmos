import { useEffect, useState } from "react";
import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, KeyRoundIcon, PlusIcon, XIcon } from "lucide-react";
import type { ApiKey } from "api/rpc";
import { FoundQuestion } from "#/components/api-keys/FoundQuestion";
import { KeyCard } from "#/components/api-keys/KeyCard";
import { Button } from "#/components/ui/button";
import { Card, CardTitle } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { createApiKey, getApiOrigin, listApiKeys } from "#/server/api-keys";
import { LINK } from "#/components/ui/looks";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Message } from "#/components/ui/message";
import { CodeBox } from "#/components/docs/CodeBox";
import { Code } from "#/components/ui/prose";
import { FINE_PRINT } from "#/components/ui/facts";

export const Route = createFileRoute("/api-keys")({
  // Only for someone signed in. Anyone else, whether by the header's "Get API key" or the
  // URL, goes to sign in, and comes back here once they have. Signing out here reloads
  // this loader (AccountMenu), which sends them off too.
  loader: async () => {
    const [origin, keys] = await Promise.all([getApiOrigin(), listApiKeys()]);
    if ("error" in keys && keys.error.code === "sign_in_required") {
      throw redirect({ to: "/sign-in", search: { redirect: "/api-keys" } });
    }
    return { origin, keys };
  },
  head: () => ({
    meta: [
      { title: "API keys | Arcosmos" },
      {
        name: "description",
        content:
          "Create and revoke your Arcosmos API keys, and disconnect the apps you've connected.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ApiKeysPage,
});

/** Where keys were kept before accounts. Those keys no longer exist; the copies are removed. */
const OLD_BROWSER_STORE = "arcosmos.api-keys.v1";

function ApiKeysPage() {
  const { origin, keys } = Route.useLoaderData();

  useEffect(() => {
    try {
      localStorage.removeItem(OLD_BROWSER_STORE);
    } catch {
      // storage blocked: nothing was kept there either
    }
  }, []);

  return (
    <ContentPage width="text">
      <PageHeading title="API keys">
        <p>
          Create a key and send it with every request. Your account page shows what each key has
          been used for.
        </p>
      </PageHeading>
      {!("error" in keys) ? (
        <Console
          keys={keys.data}
          account={keys.metadata.account.name}
          active={keys.metadata.active_keys}
          max={keys.metadata.max_active_keys}
          more={keys.metadata.page.next_cursor !== null}
        />
      ) : (
        <Message tone="error" title="Your keys couldn't be loaded">
          <p>{keys.error.message}</p>
        </Message>
      )}

      <UsingAKey origin={origin} />
    </ContentPage>
  );
}

/** A key just created: the key itself, shown only now. */
interface Created {
  id: string;
  name: string | null;
  secret: string;
}

function Console({
  keys,
  account,
  active,
  max,
  more,
}: {
  keys: ApiKey[];
  account: string;
  active: number;
  max: number;
  more: boolean;
}) {
  const router = useRouter();
  const [created, setCreated] = useState<Created | null>(null);
  // Stays once a key has been made here, so hiding the key doesn't take the question with it.
  const [madeKey, setMadeKey] = useState(false);
  const reload = () => void router.invalidate();
  // Connections (apps the person allowed, such as an MCP client) are keys too, listed apart
  // and left out of the count of keys in use, as the API leaves them out of its limit.
  const current = keys.filter((k) => k.revoked_at === null && k.connection === null);
  const connected = keys.filter((k) => k.revoked_at === null && k.connection !== null);
  const revoked = keys.filter((k) => k.revoked_at !== null);

  return (
    <>
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">
          <span className="text-foreground">{account}</span> · {active} of {max} keys in use ·{" "}
          <Link to="/account" className={LINK}>
            Usage by day, route and key
          </Link>
        </p>

        {created && <NewKey created={created} onDismiss={() => setCreated(null)} />}
        {madeKey && <FoundQuestion />}

        <CreateKeyForm
          full={active >= max}
          max={max}
          onCreated={(key) => {
            setCreated(key);
            setMadeKey(true);
            reload();
          }}
        />
      </div>

      <PageSection id="your-keys" title="Your keys">
        {current.length === 0 ? (
          <Card className="items-center py-8 text-center">
            <KeyRoundIcon className="size-5 text-nebula-soft" />
            <p className="text-sm text-muted-foreground">
              No keys yet. Create one above to start making requests.
            </p>
          </Card>
        ) : (
          <ul className="flex flex-col gap-4">
            {current.map((key) => (
              <li key={key.id}>
                <KeyCard apiKey={key} fresh={key.id === created?.id} onChange={reload} />
              </li>
            ))}
          </ul>
        )}
      </PageSection>

      {connected.length > 0 && (
        <PageSection id="connected-apps" title="Connected apps">
          <p>
            Apps you allowed to use Arcosmos as you, such as an AI assistant through the{" "}
            <Link to="/docs/guides/mcp" className={LINK}>
              MCP server
            </Link>
            . Their requests count toward your quota as a key's do, but they don't take one of your{" "}
            {max} keys. Disconnecting one stops it at once; connecting it again asks you again.
          </p>
          <ul className="flex flex-col gap-4">
            {connected.map((key) => (
              <li key={key.id}>
                <KeyCard apiKey={key} fresh={false} onChange={reload} />
              </li>
            ))}
          </ul>
        </PageSection>
      )}

      {revoked.length > 0 && (
        <PageSection id="revoked-keys" title={`${revokedHeading(revoked)} (${revoked.length})`}>
          <ul className="flex flex-col gap-4">
            {revoked.map((key) => (
              <li key={key.id}>
                <KeyCard apiKey={key} fresh={false} onChange={reload} />
              </li>
            ))}
          </ul>
          {more && <p className={FINE_PRINT}>Only the 100 newest keys are shown.</p>}
        </PageSection>
      )}
    </>
  );
}

/** What the list of keys no longer in use holds: revoked keys, disconnected apps, or both. */
function revokedHeading(revoked: ApiKey[]): string {
  const apps = revoked.filter((k) => k.connection !== null).length;
  if (apps === 0) return "Revoked keys";
  return apps === revoked.length ? "Disconnected apps" : "Revoked keys and disconnected apps";
}

function NewKey({ created, onDismiss }: { created: Created; onDismiss: () => void }) {
  return (
    <Message
      icon={KeyRoundIcon}
      title={
        <span className="flex items-start justify-between gap-2">
          <span>{created.name ? `${created.name} is ready` : "Your new key is ready"}</span>
          <Button
            variant="quiet"
            size="icon-sm"
            onClick={onDismiss}
            aria-label="Hide the new key"
            className="-mt-1"
          >
            <XIcon />
          </Button>
        </span>
      }
      className="max-w-none border-nebula/60"
    >
      <p>
        Copy it now and keep it somewhere safe. Arcosmos stores only a hash, so it won't be shown
        again.
      </p>
      <CodeBox code={created.secret} wrap label="Copy key" className="w-full" />
    </Message>
  );
}

function CreateKeyForm({
  full,
  max,
  onCreated,
}: {
  full: boolean;
  max: number;
  onCreated: (key: Created) => void;
}) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const body = await createApiKey({ data: { name: name.trim() || undefined } });
      if ("error" in body) {
        setError(body.error.message);
      } else {
        const { id, name: saved, secret } = body.data;
        onCreated({ id, name: saved, secret });
        setName("");
      }
    } catch {
      setError(
        "The Arcosmos API couldn't be reached. It may be restarting; try again in a moment.",
      );
    }
    setPending(false);
  }

  return (
    <Card>
      <CardTitle
        text={
          full
            ? `Your account has ${max} keys, as many as it may hold. Revoke one to create another.`
            : "Name it after where you'll use it, so you can tell your keys apart."
        }
      >
        Create a key
      </CardTitle>
      <form onSubmit={submit} className="flex flex-col gap-2.5 sm:flex-row">
        <label htmlFor="key-name" className="sr-only">
          Key name (optional)
        </label>
        <Input
          id="key-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (optional), such as Thesis pipeline"
          maxLength={100}
          autoComplete="off"
          disabled={full}
          aria-invalid={error ? true : undefined}
        />
        <Button variant="main" type="submit" size="lg" disabled={pending || full}>
          <PlusIcon />
          {pending ? "Creating…" : "Create key"}
        </Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <p className={FINE_PRINT}>
        Using a key is under the{" "}
        <Link to="/terms" className={LINK}>
          terms of service
        </Link>
        . They say what isn't allowed, and which data has a license that limits commercial use.
      </p>
    </Card>
  );
}

function UsingAKey({ origin }: { origin: string }) {
  const curl = `curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" \\\n  '${origin}/api/v1/objects/Proxima%20Centauri'`;

  return (
    <PageSection id="using-a-key" title="Using a key">
      <p>
        Send the key in the <Code>Authorization</Code> header with every request: the API refuses a
        request without one, or with a malformed, unknown or revoked key, with a 401.
      </p>
      <p>
        All your account's keys and connected apps share one rate limit, set by{" "}
        <Link to="/pricing" className={LINK}>
          its plan
        </Link>
        : on Free, 10 requests every 10 seconds. Past it, requests get a 429 whose{" "}
        <Code>Retry-After</Code> header says how many seconds to wait.
      </p>
      <CodeBox code={curl} lang="bash" label="Copy as curl" />
      <Button asChild className="self-start">
        <Link to="/docs/api">
          Read the API reference
          <ArrowRightIcon />
        </Link>
      </Button>
    </PageSection>
  );
}
