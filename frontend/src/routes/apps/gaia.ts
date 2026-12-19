import { createFileRoute, redirect } from "@tanstack/react-router";

// The Milky Way map's address until 2026-12-19, when it was called Gaia. It moves for good,
// keeping its search (?q=Vega), so old links still land on their star. Not a page, so this is a
// .ts file: check:design (scripts/check-design.mjs) takes each .tsx here for an app.
export const Route = createFileRoute("/apps/gaia")({
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/apps/milky-way", search, statusCode: 301 });
  },
});
