import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import {
  LookupUnreachable,
  ObjectNotFound,
  ObjectPage,
  loadObjectPage,
  objectPageHead,
} from "#/components/apps/lookup/ObjectPage";

// The page of an object that is neither a star nor a planet (a galaxy, a cluster, a nebula),
// or isn't typed, by its name's slug or its id (lib/object-paths.ts). Everything is shared
// with the other sections' pages, in components/apps/lookup/ObjectPage.tsx.
export const Route = createFileRoute("/objects/$slug")({
  loader: ({ params }) => loadObjectPage({ section: "objects", key: params.slug }),
  head: ({ loaderData, params }) =>
    objectPageHead(loaderData, { section: "objects", key: params.slug }),
  component: ObjectRoutePage,
  notFoundComponent: ObjectNotFound,
  errorComponent: PageError,
});

function ObjectRoutePage() {
  return <ObjectPage page={Route.useLoaderData()} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <LookupUnreachable />;
}
