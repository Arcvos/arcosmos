import { lazy, Suspense } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { pageHead } from "#/lib/site";

// Vite replaces `import.meta.env.DEV` with false in `vp build`, so a deployed site answers 404
// and its build doesn't hold the page.
const DesignPage = import.meta.env.DEV
  ? lazy(() => import("#/components/design/DesignPage"))
  : () => null;

// The design system's parts as they really are, for anyone making a page: only under `vp dev`.
// DESIGN.md says which to use when.
export const Route = createFileRoute("/dev/design")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () =>
    pageHead({
      title: "Design system | Arcosmos",
      description: "The parts every page of Arcosmos is made of.",
      noindex: true,
    }),
  component: () => (
    <Suspense>
      <DesignPage />
    </Suspense>
  ),
});
