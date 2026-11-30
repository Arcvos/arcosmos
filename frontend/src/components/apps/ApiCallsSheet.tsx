import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, BracesIcon } from "lucide-react";
import { CopyButton } from "#/components/apps/CopyButton";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { identifierOf } from "#/lib/identifiers";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "#/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";

/** Where the API mounts v1. */
const V1_BASE = "/api/v1";

/** One API call an app made, to show as a reader could repeat it. */
export interface ApiCall {
  /** Unique among the calls a page shows. */
  label: string;
  /** GET unless given. A POST sends `request` as its JSON body. */
  method?: "GET" | "POST";
  /** The path and query after /api/v1, already encoded. */
  path: string;
  /** A POST's JSON body, as sent. */
  request?: unknown;
  /** The response body, as the API returned it. */
  body: unknown;
  /**
   * A response that isn't JSON, such as GET /stars/all's Arrow stream: what it held, shown in
   * place of the body, and the file the curl command saves it to.
   */
  binary?: { summary: string; file: string };
  /**
   * A view of its own, in place of the URL, curl command and body: for requests the page
   * makes that aren't one API call, such as the Gaia map's octree files, logged as they go.
   */
  content?: React.ReactNode;
}

/**
 * An identifier as a path segment of a URL shown in a shell command, written as the site
 * sent it: a bare number as the HIP or Gaia DR3 designation it stands for (identifierOf).
 * encodeURIComponent leaves `'` alone, which would end a single-quoted curl argument.
 */
export function pathSegment(text: string) {
  return encodeURIComponent(identifierOf(text)).replaceAll("'", "%27");
}

/** Text as one single-quoted shell argument: each `'` closes the quote, escapes and reopens. */
function shellQuote(text: string) {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * A button that opens the API calls an app made to draw the page, with each one's URL, a
 * curl command and the JSON it returned. The apps are clients of the public API, and this
 * shows that nothing on the page came from anywhere else. `trigger` replaces the button.
 */
export function ApiCallsSheet({
  origin,
  calls,
  trigger,
}: {
  origin: string;
  calls: ApiCall[];
  trigger?: React.ReactElement;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <BracesIcon data-icon="inline-start" />
            API calls
          </Button>
        )}
      </SheetTrigger>
      <SheetContent
        side="right"
        className="w-full gap-0 border-border/60 data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border/60 px-5 py-4 pr-12">
          <SheetTitle>The API calls behind this page</SheetTitle>
          <SheetDescription>
            This page is a client of the public Arcosmos API. These are the requests it made, ready
            to repeat with your own API key, and what each returned.
          </SheetDescription>
        </SheetHeader>

        <Tabs defaultValue={calls[0]?.label} className="min-h-0 flex-1 gap-0">
          {calls.length > 1 && (
            <TabsList variant="line" className="w-full justify-start overflow-x-auto px-4 pt-2">
              {calls.map((call) => (
                <TabsTrigger key={call.label} value={call.label} className="flex-none px-2">
                  {call.label}
                </TabsTrigger>
              ))}
            </TabsList>
          )}
          {calls.map((call) => (
            <TabsContent key={call.label} value={call.label} className="flex min-h-0 flex-col">
              {call.content ?? <CallDetail origin={origin} call={call} />}
            </TabsContent>
          ))}
        </Tabs>

        <div className="border-t border-border/60 px-5 py-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2 text-nebula-soft">
            <Link to="/docs/api">
              Read the API reference
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function CallDetail({ origin, call }: { origin: string; call: ApiCall }) {
  const method = call.method ?? "GET";
  const url = `${origin}${V1_BASE}${call.path}`;
  // Every route needs a key: the reader repeats the call with their own.
  const auth = `-H "Authorization: Bearer $ARCOSMOS_API_KEY"`;
  const curl =
    method === "POST"
      ? [
          `curl -X POST ${shellQuote(url)}`,
          auth,
          `-H 'Content-Type: application/json'`,
          `-d ${shellQuote(JSON.stringify(call.request))}`,
        ].join(" \\\n  ")
      : `curl ${auth} ${shellQuote(url)}${call.binary ? ` -o ${shellQuote(call.binary.file)}` : ""}`;
  const json = call.binary ? "" : JSON.stringify(call.body, null, 2);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-background/50 p-2.5">
        <Badge className="mt-px h-5 shrink-0 font-mono text-[10px]">{method}</Badge>
        <code className="flex-1 font-mono text-xs leading-5 break-all text-foreground/90">
          {V1_BASE}
          {call.path}
        </code>
        <CopyButton text={curl} label="Copy as curl" />
      </div>
      {call.request !== undefined && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">Request body</p>
          <pre className="max-h-32 overflow-auto rounded-lg border border-border bg-void p-3 font-mono text-[11.5px] leading-relaxed break-all whitespace-pre-wrap text-foreground/85">
            {JSON.stringify(call.request)}
          </pre>
        </div>
      )}
      {call.binary ? (
        <p className="rounded-lg border border-border bg-void p-3 text-xs leading-relaxed text-foreground/85">
          {call.binary.summary}
        </p>
      ) : (
        <div className="relative min-h-0 flex-1">
          <div className="absolute top-2 right-2 z-10">
            <CopyButton text={json} label="Copy JSON" />
          </div>
          <pre className="h-full overflow-auto rounded-lg border border-border bg-void p-3 pr-10 font-mono text-[11.5px] leading-relaxed text-foreground/85">
            {json}
          </pre>
        </div>
      )}
    </div>
  );
}
