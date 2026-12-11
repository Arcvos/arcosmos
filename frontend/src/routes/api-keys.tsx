import { useEffect, useState } from "react";
import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { ArrowRightIcon, CircleAlertIcon, KeyRoundIcon, PlusIcon, XIcon } from "lucide-react";
import type { ApiKey } from "api/rpc";
import { KeyCard } from "#/components/api-keys/KeyCard";
import { CopyButton } from "#/components/apps/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { createApiKey, getApiOrigin, listApiKeys } from "#/server/api-keys";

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
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <section className="gutter mx-auto flex max-w-3xl flex-col items-center gap-5 pt-[clamp(3rem,10svh,6rem)] pb-12 text-center">
        <h1 className="font-display text-[clamp(2rem,5vw,3.75rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
          API Keys
        </h1>
        <p className="max-w-[56ch] text-lg leading-relaxed text-foreground/85">
          Create a key and send it with every request. Your account page shows what each key has
          been used for.
        </p>
      </section>

      <div className="gutter mx-auto flex max-w-3xl flex-col gap-6">
        {!("error" in keys) ? (
          <Console
            keys={keys.data}
            account={keys.metadata.account.name}
            active={keys.metadata.active_keys}
            max={keys.metadata.max_active_keys}
            more={keys.metadata.page.next_cursor !== null}
          />
        ) : (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Your keys couldn't be loaded</AlertTitle>
            <AlertDescription>{keys.error.message}</AlertDescription>
          </Alert>
        )}

        <UsingAKey origin={origin} />
      </div>
    </main>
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
  const reload = () => void router.invalidate();
  // Connections (apps the person allowed, such as an MCP client) are keys too, listed apart
  // and left out of the count of keys in use, as the API leaves them out of its limit.
  const current = keys.filter((k) => k.revoked_at === null && k.connection === null);
  const connected = keys.filter((k) => k.revoked_at === null && k.connection !== null);
  const revoked = keys.filter((k) => k.revoked_at !== null);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        <span className="text-foreground">{account}</span> · {active} of {max} keys in use ·{" "}
        <Link to="/account" className="text-nebula-soft underline-offset-4 hover:underline">
          Usage by day, route and key
        </Link>
      </p>

      {created && <NewKey created={created} onDismiss={() => setCreated(null)} />}

      <CreateKeyForm
        full={active >= max}
        max={max}
        onCreated={(key) => {
          setCreated(key);
          reload();
        }}
      />

      <section aria-labelledby="your-keys" className="flex flex-col gap-4">
        <h2 id="your-keys" className="text-base font-medium">
          Your keys
        </h2>
        {current.length === 0 ? (
          <Card className="items-center gap-2 px-6 py-10 text-center">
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
      </section>

      {connected.length > 0 && (
        <section aria-labelledby="connected-apps" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="connected-apps" className="text-base font-medium">
              Connected apps
            </h2>
            <p className="text-sm text-muted-foreground">
              Apps you allowed to use Arcosmos as you, such as an AI assistant through the{" "}
              <Link
                to="/docs/guides/mcp"
                className="text-nebula-soft underline-offset-4 hover:underline"
              >
                MCP server
              </Link>
              . Their requests count toward your quota as a key's do, but they don't take one of
              your {max} keys. Disconnecting one stops it at once; connecting it again asks you
              again.
            </p>
          </div>
          <ul className="flex flex-col gap-4">
            {connected.map((key) => (
              <li key={key.id}>
                <KeyCard apiKey={key} fresh={false} onChange={reload} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {revoked.length > 0 && (
        <section aria-labelledby="revoked-keys" className="flex flex-col gap-4">
          <h2 id="revoked-keys" className="text-base font-medium">
            {revokedHeading(revoked)}{" "}
            <span className="text-muted-foreground">({revoked.length})</span>
          </h2>
          <ul className="flex flex-col gap-4">
            {revoked.map((key) => (
              <li key={key.id}>
                <KeyCard apiKey={key} fresh={false} onChange={reload} />
              </li>
            ))}
          </ul>
          {more && (
            <p className="text-xs text-muted-foreground">Only the 100 newest keys are shown.</p>
          )}
        </section>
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
    <Alert className="border-nebula/60">
      <KeyRoundIcon />
      <AlertTitle className="flex items-start justify-between gap-2">
        <span>{created.name ? `${created.name} is ready` : "Your new key is ready"}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onDismiss}
          aria-label="Hide the new key"
          className="-mt-1 text-muted-foreground"
        >
          <XIcon />
        </Button>
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>
          Copy it now and keep it somewhere safe. Arcosmos stores only a hash, so it won't be shown
          again.
        </p>
        <span className="flex w-full items-center gap-2 rounded-lg border border-border bg-background/50 py-1.5 pr-1.5 pl-3">
          <code className="flex-1 font-mono text-[13px] break-all text-foreground">
            {created.secret}
          </code>
          <CopyButton text={created.secret} label="Copy key" />
        </span>
      </AlertDescription>
    </Alert>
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
    <Card className="gap-4 px-5 py-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium">Create a key</h2>
        <p className="text-sm text-muted-foreground">
          {full
            ? `Your account has ${max} keys, as many as it may hold. Revoke one to create another.`
            : "Name it after where you'll use it, so you can tell your keys apart."}
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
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
          className="h-9"
          disabled={full}
          aria-invalid={error ? true : undefined}
        />
        <Button type="submit" size="lg" disabled={pending || full} className="shrink-0">
          <PlusIcon data-icon="inline-start" />
          {pending ? "Creating…" : "Create key"}
        </Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </Card>
  );
}

function UsingAKey({ origin }: { origin: string }) {
  const curl = `curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" \\\n  '${origin}/api/v1/objects/Proxima%20Centauri'`;

  return (
    <section aria-labelledby="using-a-key" className="mt-6 flex flex-col gap-3">
      <h2 id="using-a-key" className="text-base font-medium">
        Using a key
      </h2>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Send the key in the <code className="font-mono text-nebula-soft">Authorization</code> header
        with every request: the API refuses a request without one, or with a malformed, unknown or
        revoked key, with a 401. Each key may make about 100 requests every 10 seconds; past that,
        requests get a 429 until the window has passed.
      </p>
      <div className="relative">
        <div className="absolute top-2 right-2">
          <CopyButton text={curl} label="Copy as curl" />
        </div>
        <pre className="overflow-x-auto rounded-lg border border-border bg-void p-3 pr-10 font-mono text-[12px] leading-relaxed text-foreground/85">
          {curl}
        </pre>
      </div>
      <Button asChild variant="ghost" size="sm" className="-ml-2 self-start text-nebula-soft">
        <Link to="/docs/api">
          Read the API reference
          <ArrowRightIcon data-icon="inline-end" />
        </Link>
      </Button>
    </section>
  );
}
