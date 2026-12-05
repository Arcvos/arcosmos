import { lazy, Suspense } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { pageHead } from "#/lib/site";

// The interactive reference: Scalar, for trying requests with a key. The reference search
// engines index is /docs/api, written out on the server from the same document, which links
// each route here; this page draws itself in the browser, so it stays out of search results.
//
// Scalar renders in the browser only. On the server this is a stub, so the renderer never
// enters the Worker bundle; in the browser it loads with the first visit to this page.
const ApiReference = import.meta.env.SSR
  ? () => null
  : lazy(() => import("#/components/docs/ApiReference"));

export const Route = createFileRoute("/docs/api/interactive")({
  head: () =>
    pageHead({
      title: "Interactive API reference | Arcosmos",
      description:
        "Try every endpoint of the Arcosmos API with your own key: object resolution, spatial and cone searches, stars, exoplanets and catalogs.",
      noindex: true,
    }),
  component: ApiDocs,
});

function ApiDocs() {
  return (
    <main className="min-h-svh pt-(--header-height)">
      <ClientOnly fallback={<Loading />}>
        <Suspense fallback={<Loading />}>
          <ApiReference />
        </Suspense>
      </ClientOnly>
    </main>
  );
}

function Loading() {
  return (
    <div className="gutter flex min-h-[60svh] flex-col items-center justify-center gap-2 text-muted-foreground">
      <p>Loading the API reference…</p>
      <noscript>
        <p>
          Trying requests needs JavaScript. The{" "}
          <a href="/docs/api" className="text-foreground underline">
            API reference
          </a>{" "}
          has every route without it.
        </p>
      </noscript>
    </div>
  );
}
