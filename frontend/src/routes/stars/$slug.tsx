import { createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import {
  LookupUnreachable,
  ObjectNotFound,
  ObjectPage,
  loadObjectPage,
  objectPageHead,
} from "#/components/apps/lookup/ObjectPage";

// A star's page, brown dwarfs and multiple stars too, by its name's slug or its id
// (lib/object-paths.ts). Everything is shared with the other sections' pages, in
// components/apps/lookup/ObjectPage.tsx.
export const Route = createFileRoute("/stars/$slug")({
  loader: ({ params }) => loadObjectPage({ section: "stars", key: params.slug }),
  head: ({ loaderData, params }) =>
    objectPageHead(loaderData, { section: "stars", key: params.slug }),
  component: StarPage,
  notFoundComponent: ObjectNotFound,
  errorComponent: PageError,
});

function StarPage() {
  return <ObjectPage page={Route.useLoaderData()} />;
}

function PageError({ error }: ErrorComponentProps) {
  console.error(error);
  return <LookupUnreachable />;
}
