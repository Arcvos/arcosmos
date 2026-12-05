import { createFileRoute, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { ConstellationsView, Picker } from "#/components/apps/constellations/ConstellationsView";
import { FIGURES } from "#/components/apps/constellations/figures";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { loadConstellation } from "#/components/apps/constellations/data";
import { appHead } from "#/lib/structured-data";
import { constellationUrl } from "#/components/apps/constellations/address";

interface ConstellationsSearch {
  /** The constellation shown, by its key (`ursa-major`). Without one, the first. */
  c?: string;
  /** The picked star, by its designation (`alf Ori`). */
  star?: string;
}

/** The constellation a visit without a query opens on. */
const DEFAULT = FIGURES[0].key;

/** A figure's place in the carousel, the first for a key that names none. */
function indexOf(key: string | undefined) {
  return Math.max(
    0,
    FIGURES.findIndex((f) => f.key === key),
  );
}

/** How long a constellation's stars are kept, so paging back and forth doesn't ask again. */
const KEPT_MS = 10 * 60_000;

export const Route = createFileRoute("/apps/constellations")({
  validateSearch: (search: Record<string, unknown>): ConstellationsSearch => {
    const c = typeof search.c === "string" && FIGURES.some((f) => f.key === search.c) && search.c;
    const star = typeof search.star === "string" && search.star.trim().slice(0, 40);
    return { ...(c && { c }), ...(star && { star }) };
  },
  // Only the constellation: picking a star doesn't ask for its stars again.
  loaderDeps: ({ search }) => ({ c: search.c ?? DEFAULT }),
  loader: ({ deps }) => loadConstellation(deps.c),
  staleTime: KEPT_MS,
  preloadStaleTime: KEPT_MS,
  head: ({ match }) => {
    const figure = FIGURES[indexOf(match.search.c)];
    const chosen = match.search.c !== undefined;
    return appHead("/apps/constellations", {
      // A constellation's page answers "Orion constellation stars"; the app's own (Orion's)
      // is the constellations as a whole.
      title: chosen
        ? `${figure.name} constellation: its stars and their names | Arcosmos`
        : `${figure.name} and ${FIGURES.length - 1} more constellations: star charts and names | Arcosmos`,
      description: chosen
        ? `${figure.name}, ${figure.meaning}: a star chart of the ${figure.stars.length} stars that draw its figure, each named, with its distance, type and size a click away.`
        : `Star charts of ${FIGURES.length} well-known constellations, from Orion and Ursa Major to Cassiopeia and the Southern Cross. Every star is named, with its distance, type and size a click away.`,
      // The picked star only opens a card; the first constellation's page is the app's own.
      canonical: constellationUrl(figure.key),
    });
  },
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
      index={indexOf(search.c)}
      data={data}
      pending={pending}
      star={search.star}
    />
  );
}

function ConstellationsError({ error }: ErrorComponentProps) {
  const search = Route.useSearch();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={
        <ViewportPanel
          inline
          search={<Picker index={indexOf(search.c)} />}
          pending={false}
          header={null}
        />
      }
    >
      <AppUnreachable app="constellation viewer" />
    </PanelPage>
  );
}
