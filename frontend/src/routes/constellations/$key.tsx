import {
  createFileRoute,
  notFound,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { constellationUrl } from "#/components/apps/constellations/address";
import { ConstellationsView, Picker } from "#/components/apps/constellations/ConstellationsView";
import { KEPT_MS, loadConstellation } from "#/components/apps/constellations/data";
import { FIGURES } from "#/components/apps/constellations/figures";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel } from "#/components/apps/viewport/ViewportPanel";
import { appHead } from "#/lib/structured-data";

interface ConstellationSearch {
  /** The picked star, by its designation (`alf Ori`). */
  star?: string;
}

/** A constellation's place in the carousel, or -1 for a key that names none. */
function indexOf(key: string) {
  return FIGURES.findIndex((f) => f.key === key);
}

// A constellation's page (/constellations/orion): the constellation viewer on it. Paging the
// carousel moves from one constellation's page to the next, on this one route, so the
// carousel stays and slides. The viewer's own page, /apps/constellations, opens on the first.
export const Route = createFileRoute("/constellations/$key")({
  validateSearch: (search: Record<string, unknown>): ConstellationSearch => {
    const star = typeof search.star === "string" && search.star.trim().slice(0, 40);
    return star ? { star } : {};
  },
  // Only the constellation: picking a star doesn't ask for its stars again.
  loader: ({ params }) => {
    if (indexOf(params.key) < 0) throw notFound();
    return loadConstellation(params.key);
  },
  staleTime: KEPT_MS,
  preloadStaleTime: KEPT_MS,
  head: ({ params }) => {
    const figure = FIGURES[indexOf(params.key)];
    if (!figure) {
      return appHead("/apps/constellations", {
        title: "Page not found | Arcosmos",
        description: "No constellation is drawn by that name.",
        noindex: true,
      });
    }
    return appHead("/apps/constellations", {
      // Answers "Orion constellation stars" and "Orion star names".
      title: `${figure.name} constellation: its stars and their names | Arcosmos`,
      description: `${figure.name}, ${figure.meaning}: a star chart of the ${figure.stars.length} stars that draw its figure, each named, with its distance, type and size a click away.`,
      canonical: constellationUrl(figure.key),
    });
  },
  component: ConstellationPage,
  errorComponent: ConstellationError,
});

function ConstellationPage() {
  const { key } = Route.useParams();
  const { star } = Route.useSearch();
  const data = Route.useLoaderData();
  // Loading, not navigating: picking a star changes the URL without asking for anything.
  const pending = useRouterState({ select: (s) => s.isLoading });
  return (
    <ConstellationsView
      route="/constellations/$key"
      index={indexOf(key)}
      data={data}
      pending={pending}
      star={star}
    />
  );
}

function ConstellationError({ error }: ErrorComponentProps) {
  const { key } = Route.useParams();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={
        <ViewportPanel
          inline
          search={<Picker index={Math.max(0, indexOf(key))} />}
          pending={false}
          header={null}
        />
      }
    >
      <AppUnreachable app="constellation viewer" />
    </PanelPage>
  );
}
