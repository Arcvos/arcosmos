// A list the API pages, on an object's page: its rows so far, and the next page by its cursor.
import { useState } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { CHIP } from "#/components/ui/looks";

/** A page of rows, as the API's paged routes answer. */
interface PageBody<Row> {
  data: Row[];
  metadata: { page: { total: number; next_cursor: string | null } };
}

/** The rows of a paged list, which grow a page at a time, from its first page. */
export function usePages<Row>(
  first: PageBody<Row> | null,
  /** Asks for the page a cursor names. */
  next: (cursor: string) => Promise<PageBody<Row> | { error: { message: string } }>,
) {
  const [rows, setRows] = useState<Row[]>(first?.data ?? []);
  const [page, setPage] = useState(first?.metadata.page ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMore() {
    if (!page?.next_cursor) return;
    setLoading(true);
    setError(null);
    try {
      const body = await next(page.next_cursor);
      if ("error" in body) {
        setError(body.error.message);
      } else {
        setRows((current) => [...current, ...body.data]);
        setPage(body.metadata.page);
      }
    } catch {
      setError("The API couldn't be reached. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return { rows, page, loading, error, loadMore };
}

/** How many of a paged list's rows show, and the button for the next page. */
export function LoadMore({
  pages,
  noun,
}: {
  pages: Pick<ReturnType<typeof usePages>, "page" | "loading" | "error" | "loadMore"> & {
    rows: readonly unknown[];
  };
  /** What the rows are: "links". */
  noun: string;
}) {
  const { rows, page, loading, error, loadMore } = pages;
  if (!page) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <span>
        Showing {rows.length.toLocaleString("en-US")} of {page.total.toLocaleString("en-US")} {noun}
      </span>
      {page.next_cursor && (
        <button type="button" onClick={loadMore} disabled={loading} className={CHIP}>
          {loading && <LoaderCircleIcon className="animate-spin" />}
          Load more
        </button>
      )}
      {error && <span className="text-destructive">{error}</span>}
    </div>
  );
}
