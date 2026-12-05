import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import {
  LookupUnreachable,
  ObjectNotFound,
  ObjectPage,
  loadObjectPage,
  objectPageHead,
} from "#/components/apps/lookup/ObjectPage";

// A planet's page, the Solar System's and exoplanets alike, by its name's slug or its id
// (lib/object-paths.ts). Everything is shared with the other sections' pages, in
// components/apps/lookup/ObjectPage.tsx.
export const Route = createFileRoute("/planets/$slug")({
  loader: ({ params }) => loadObjectPage({ section: "planets", key: params.slug }),
  head: ({ loaderData, params }) =>
    objectPageHead(loaderData, { section: "planets", key: params.slug }),
  component: PlanetPage,
  notFoundComponent: ObjectNotFound,
  errorComponent: PageError,
});

function PlanetPage() {
  return <ObjectPage page={Route.useLoaderData()} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <LookupUnreachable />;
}
