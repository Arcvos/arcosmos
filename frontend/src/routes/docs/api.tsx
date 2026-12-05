import { lazy, Suspense } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { pageHead, siteUrl } from "#/lib/site";

// Scalar renders in the browser only. On the server this is a stub, so the renderer never
// enters the Worker bundle; in the browser it loads with the first visit to this page.
const ApiReference = import.meta.env.SSR
  ? () => null
  : lazy(() => import("#/components/docs/ApiReference"));

export const Route = createFileRoute("/docs/api")({
  head: () =>
    pageHead({
      title: "API reference | Arcosmos",
      description:
        "Every endpoint of the Arcosmos API: object resolution, spatial and cone searches, stars, exoplanets and catalogs, with parameters, response shapes and examples.",
      canonical: siteUrl("/docs/api"),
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
          The reference needs JavaScript. The{" "}
          <a href="/docs/api/openapi.json" className="text-foreground underline">
            OpenAPI document
          </a>{" "}
          has everything it shows.
        </p>
      </noscript>
    </div>
  );
}
