import {
  createFileRoute,
  redirect,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { ConstellationsView, Picker } from "#/components/apps/constellations/ConstellationsView";
import { KEPT_MS, loadConstellation } from "#/components/apps/constellations/data";
import { FIGURES } from "#/components/apps/constellations/figures";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { siteUrl } from "#/lib/site";
import { appHead } from "#/lib/structured-data";

interface ConstellationsSearch {
  /** A constellation, by its key (`ursa-major`): its page is /constellations/ursa-major. */
  c?: string;
  /** The picked star, by its designation (`alf Ori`). */
  star?: string;
}

/** The constellation the app's own page shows. */
const FIRST = FIGURES[0];

// The constellation viewer's own page, open on the first constellation. `?c=` names a
// constellation, whose page is /constellations/<key> (routes/constellations/$key.tsx), so it
// moves there (301) with any picked star.
export const Route = createFileRoute("/apps/constellations")({
  validateSearch: (search: Record<string, unknown>): ConstellationsSearch => {
    const c = typeof search.c === "string" && FIGURES.some((f) => f.key === search.c) && search.c;
    const star = typeof search.star === "string" && search.star.trim().slice(0, 40);
    return { ...(c && { c }), ...(star && { star }) };
  },
  beforeLoad: ({ search }) => {
    if (search.c) {
      throw redirect({
        to: "/constellations/$key",
        params: { key: search.c },
        search: search.star ? { star: search.star } : {},
        statusCode: 301,
      });
    }
  },
  // Picking a star doesn't ask for the stars again.
  loader: () => loadConstellation(FIRST.key),
  staleTime: KEPT_MS,
  preloadStaleTime: KEPT_MS,
  head: () =>
    appHead("/apps/constellations", {
      // The constellations as a whole; each one's own page answers searches for it.
      title: `${FIRST.name} and ${FIGURES.length - 1} more constellations: star charts and names | Arcosmos`,
      description: `Star charts of ${FIGURES.length} well-known constellations, from Orion and Ursa Major to Cassiopeia and the Southern Cross. Every star is named, with its distance, type and size a click away.`,
      // The picked star only opens a card.
      canonical: siteUrl("/apps/constellations"),
    }),
  component: ConstellationsPage,
  errorComponent: ConstellationsError,
});

function ConstellationsPage() {
  const search = Route.useSearch();
  const data = Route.useLoaderData();
  // Loading, not navigating: picking a star changes the URL without asking for anything.
  const pending = useRouterState({ select: (s) => s.isLoading });
  return (
    <ConstellationsView
      route="/apps/constellations"
      index={0}
      data={data}
      pending={pending}
      star={search.star}
    />
  );
}

function ConstellationsError({ error }: ErrorComponentProps) {
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={<ViewportPanel inline search={<Picker index={0} />} pending={false} header={null} />}
    >
      <AppUnreachable app="constellation viewer" />
    </PanelPage>
  );
}
