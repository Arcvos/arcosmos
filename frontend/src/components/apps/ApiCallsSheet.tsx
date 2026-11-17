import { Link } from "@tanstack/react-router";
import { ArrowRightIcon, BracesIcon } from "lucide-react";
import { CopyButton } from "#/components/apps/CopyButton";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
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
  label: string;
  /** The path and query after /api/v1, already encoded. */
  path: string;
  /** The response body, as the API returned it. */
  body: unknown;
}

/**
 * A path segment for a URL shown in a shell command. encodeURIComponent leaves `'` alone,
 * which would end a single-quoted curl argument.
 */
export function pathSegment(text: string) {
  return encodeURIComponent(text).replaceAll("'", "%27");
}

/**
 * A button that opens the API calls an app made to draw the page, with each one's URL, a
 * curl command and the JSON it returned. The apps are clients of the public API, and this
 * shows that nothing on the page came from anywhere else.
 */
export function ApiCallsSheet({ origin, calls }: { origin: string; calls: ApiCall[] }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <BracesIcon data-icon="inline-start" />
          API calls
        </Button>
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
              <CallDetail origin={origin} call={call} />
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
  const url = `${origin}${V1_BASE}${call.path}`;
  // Every route needs a key: the reader repeats the call with their own.
  const curl = `curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" '${url}'`;
  const json = JSON.stringify(call.body, null, 2);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-background/50 p-2.5">
        <Badge className="mt-px h-5 shrink-0 font-mono text-[10px]">GET</Badge>
        <code className="flex-1 font-mono text-xs leading-5 break-all text-foreground/90">
          {V1_BASE}
          {call.path}
        </code>
        <CopyButton text={curl} label="Copy as curl" />
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute top-2 right-2 z-10">
          <CopyButton text={json} label="Copy JSON" />
        </div>
        <pre className="h-full overflow-auto rounded-lg border border-border bg-void p-3 pr-10 font-mono text-[11.5px] leading-relaxed text-foreground/85">
          {json}
        </pre>
      </div>
    </div>
  );
}
