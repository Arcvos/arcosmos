// The pieces the star lists' pages share (components/lists/lists.ts): the table's frame, the
// API request that gives the same list, the catalogs it came from, and what a page shows when
// the API can't be reached.
import { q, roundToSignificant } from "@arcosmos/astronomy";
import { useRouter } from "@tanstack/react-router";
import type { CatalogInfo } from "api/rpc";
import { RotateCwIcon } from "lucide-react";
import { curlOf } from "#/components/docs/curl";
import { CatalogCard } from "#/components/apps/parts";
import { ContentPage, PageHeading, PageSection } from "#/components/layout/ContentPage";
import { Button } from "#/components/ui/button";
import { Table } from "#/components/ui/table";
import { CodeBox } from "#/components/docs/CodeBox";
import { Card } from "#/components/ui/card";
import { Message } from "#/components/ui/message";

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
    <Card flush>
      <Table className="tabular-nums">{children}</Table>
    </Card>
  );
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
      <div className="flex max-w-3xl flex-col gap-4">{children}</div>
      <CodeBox code={curl} lang="bash" wrap label="Copy as curl" className="max-w-3xl" />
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
      <div className="flex max-w-3xl flex-col gap-4">{children}</div>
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
      <Message tone="error" title="The list couldn't reach the Arcosmos API">
        <p>It may be restarting. Try again in a moment.</p>
        <Button size="sm" onClick={() => router.invalidate()}>
          <RotateCwIcon />
          Try again
        </Button>
      </Message>
    </ContentPage>
  );
}
