import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CircleAlertIcon,
  HardDriveIcon,
  KeyRoundIcon,
  PlusIcon,
} from "lucide-react";
import { KeyCard } from "#/components/api-keys/KeyCard";
import { addStoredKey, useStoredKeys } from "#/components/api-keys/store";
import { CopyButton } from "#/components/apps/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Input } from "#/components/ui/input";
import { createApiKey, getApiOrigin } from "#/server/api-keys";

export const Route = createFileRoute("/api-keys")({
  loader: () => getApiOrigin(),
  head: () => ({
    meta: [
      { title: "API keys | Arcosmos" },
      {
        name: "description",
        content:
          "Create an Arcosmos API key, send it with every request, and see which calls each key has made.",
      },
    ],
  }),
  component: ApiKeysPage,
});

function ApiKeysPage() {
  const origin = Route.useLoaderData();
  const keys = useStoredKeys();
  // The key created on this visit, highlighted and shown in full.
  const [fresh, setFresh] = useState<string | null>(null);

  return (
    <main className="relative isolate pt-(--header-height) pb-24">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-128 bg-[radial-gradient(60%_70%_at_50%_0%,color-mix(in_oklab,var(--color-nebula)_24%,transparent),transparent_70%)]"
      />

      <section className="gutter mx-auto flex max-w-3xl flex-col items-center gap-5 pt-[clamp(3rem,10svh,6rem)] pb-12 text-center">
        <Badge variant="outline" className="border-nebula/50 bg-background/40">
          Free while in development
        </Badge>
        <h1 className="font-display text-[clamp(2rem,5vw,3.75rem)] leading-[0.95] font-black text-balance font-stretch-125% uppercase">
          API Keys
        </h1>
        <p className="max-w-[56ch] text-lg leading-relaxed text-foreground/85">
          Create a key, send it with every request, and see each call it has made: the route, the
          status and how long the API took.
        </p>
      </section>

      <div className="gutter mx-auto flex max-w-3xl flex-col gap-6">
        <Alert>
          <HardDriveIcon />
          <AlertTitle>Your keys are kept in this browser</AlertTitle>
          <AlertDescription>
            There are no accounts yet, so the keys you create are stored only here. Clearing this
            site's data, or switching browsers, loses them from this page. A lost key keeps working
            until it is revoked, so revoke a key here before you clear anything.
          </AlertDescription>
        </Alert>

        <CreateKeyForm onCreated={setFresh} />

        <section aria-labelledby="your-keys" className="flex flex-col gap-4">
          <h2 id="your-keys" className="text-base font-medium">
            Keys in this browser{" "}
            {keys.length > 0 && <span className="text-muted-foreground">({keys.length})</span>}
          </h2>
          {keys.length === 0 ? (
            <Card className="items-center gap-2 px-6 py-10 text-center">
              <KeyRoundIcon className="size-5 text-nebula-soft" />
              <p className="text-sm text-muted-foreground">
                No keys yet. Create one above to start tracking your requests.
              </p>
            </Card>
          ) : (
            <ul className="flex flex-col gap-4">
              {keys.map((key) => (
                <li key={key.id}>
                  <KeyCard apiKey={key} fresh={key.id === fresh} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <UsingAKey origin={origin} />
      </div>
    </main>
  );
}

function CreateKeyForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A key the browser refused to store, shown here so it isn't lost.
  const [unsaved, setUnsaved] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setUnsaved(null);
    try {
      const body = await createApiKey({ data: { name: name.trim() || undefined } });
      if ("error" in body) {
        setError(body.error.message);
      } else {
        const { id, name: saved, prefix, secret, created_at } = body.data;
        if (addStoredKey({ id, name: saved, prefix, secret, created_at })) {
          onCreated(id);
          setName("");
        } else {
          setUnsaved(secret);
        }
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
          Name it after where you'll use it, so you can tell your keys apart.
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
          aria-invalid={error ? true : undefined}
        />
        <Button type="submit" size="lg" disabled={pending} className="shrink-0">
          <PlusIcon data-icon="inline-start" />
          {pending ? "Creating…" : "Create key"}
        </Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {unsaved && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>This browser wouldn't store the key</AlertTitle>
          <AlertDescription>
            <p>Copy it now. It won't be shown again, and this page can't list it.</p>
            <span className="flex items-center gap-2">
              <code className="font-mono text-xs break-all text-foreground">{unsaved}</code>
              <CopyButton text={unsaved} label="Copy key" />
            </span>
          </AlertDescription>
        </Alert>
      )}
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
