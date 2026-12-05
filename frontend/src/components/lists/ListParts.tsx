// The pieces the star lists' pages share (components/lists/lists.ts): the table's frame, the
// API request that gives the same list, the catalogs it came from, and what a page shows when
// the API can't be reached.
import { q, roundToSignificant } from "@arcosmos/astronomy";
import { useRouter } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { CircleAlertIcon, RotateCwIcon } from "lucide-react";
import { CopyButton } from "#/components/apps/CopyButton";
import { CatalogCard } from "#/components/apps/parts";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Button } from "#/components/ui/button";
import { Table } from "#/components/ui/table";

/**
 * A distance in light-years to three significant digits, for a sentence that only places a
 * star ("4.25 light-years"); the table gives it rounded to its uncertainty.
 */
export function lightYearsAbout(distance: { value: number; unit: string }) {
  return roundToSignificant(q(distance.value, distance.unit).to("ly").value);
}

/** A list's table, framed as the apps' tables are, scrolling sideways on a narrow screen. */
export function ListTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border/60">
      <Table className="tabular-nums">{children}</Table>
    </div>
  );
}

/** The curl command for a GET of the public API, with the reader's own key. */
export function curlOf(origin: string, path: string) {
  return `curl -H "Authorization: Bearer $ARCOSMOS_API_KEY" '${origin}/api/v1${path}'`;
}

/** The request that gives the same list from the API, to copy. */
export function ListRequest({
  origin,
  path,
  children,
}: {
  origin: string;
  path: string;
  children: React.ReactNode;
}) {
  const curl = curlOf(origin, path);
  return (
    <PageSection title="From the API">
      <div className="flex max-w-3xl flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </div>
      <div className="flex max-w-3xl items-start gap-2 rounded-lg border border-border bg-void p-3">
        <code className="flex-1 font-mono text-xs leading-5 break-all text-foreground/90">
          {curl}
        </code>
        <CopyButton text={curl} label="Copy as curl" />
      </div>
    </PageSection>
  );
}

/** The catalogs a list's values came from, with their licenses and citations. */
export function ListSources({ catalogs }: { catalogs: CatalogInfo[] }) {
  if (catalogs.length === 0) return null;
  return (
    <PageSection title="Sources">
      <div className="grid gap-3 md:grid-cols-2">
        {catalogs.map((catalog) => (
          <CatalogCard key={catalog.id} catalog={catalog} />
        ))}
      </div>
    </PageSection>
  );
}

/** Notes under a list: how it was made and what to keep in mind reading it. */
export function ListNotes({
  title = "About this list",
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <PageSection title={title}>
      <div className="flex max-w-3xl flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </div>
    </PageSection>
  );
}

/** A list's page when the API couldn't be reached: its heading, and a way to try again. */
export function ListUnreachable({ title }: { title: string }) {
  const router = useRouter();
  return (
    <ContentPage>
      <PageHeading eyebrow="Star lists" title={title}>
        <p>This list is read from the Arcosmos API.</p>
      </PageHeading>
      <Alert variant="destructive" className="max-w-3xl">
        <CircleAlertIcon />
        <AlertTitle>The list couldn't reach the Arcosmos API</AlertTitle>
        <AlertDescription>
          <p>It may be restarting. Try again in a moment.</p>
          <Button variant="outline" size="sm" onClick={() => router.invalidate()}>
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    </ContentPage>
  );
}
