import { createFileRoute, redirect } from "@tanstack/react-router";
import { NEAREST_STARS } from "#/components/apps/lookup/NearbyStars";
import { objectLink } from "#/lib/object-routes";
import { findObjectPage } from "#/server/objects";

// Where the stellar neighborhood was until 2026-12-19: a 3D map of the stars around any nearby
// star. The Milky Way map took its place, and each star's page lists the stars nearest it, so
// the app's address moves for good to the map, and a search of it (?q=Vega) to that list. Not a
// page, so this is a .ts file: check:design (scripts/check-design.mjs) takes each .tsx here for
// an app.
export const Route = createFileRoute("/apps/neighborhood")({
  // The router parses search values as JSON, so ?q=70890 arrives as a number.
  validateSearch: ({ q }: Record<string, unknown>): { q?: string | number } =>
    typeof q === "string" || typeof q === "number" ? { q } : {},
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: async ({ deps }) => {
    const q = String(deps.q ?? "").trim();
    if (!q) throw redirect({ to: "/apps/milky-way", statusCode: 301 });
    const { path } = await findObjectPage({ data: q });
    if (!path) throw redirect({ to: "/apps/lookup", search: { q }, statusCode: 301 });
    throw redirect({ ...objectLink(path), hash: NEAREST_STARS, statusCode: 301 });
  },
});
