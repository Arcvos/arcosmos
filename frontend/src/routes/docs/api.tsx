import { lazy, Suspense } from "react";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";

// Scalar renders in the browser only. On the server this is a stub, so the renderer never
// enters the Worker bundle; in the browser it loads with the first visit to this page.
const ApiReference = import.meta.env.SSR
  ? () => null
  : lazy(() => import("#/components/docs/ApiReference"));

export const Route = createFileRoute("/docs/api")({
  head: () => ({
    meta: [
      { title: "API reference | Arcosmos" },
      {
        name: "description",
        content:
          "Every endpoint of the Arcosmos API: object resolution, spatial and cone searches, stars, exoplanets and catalogs, with parameters, response shapes and examples.",
      },
    ],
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
