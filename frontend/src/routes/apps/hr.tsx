import {
  createFileRoute,
  useNavigate,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { AppUnreachable } from "#/components/apps/AppLayout";
import { HrView } from "#/components/apps/hr/HrView";
import { parseSearch, type HrSearch } from "#/components/apps/hr/search";
import { identifierOf } from "#/lib/identifiers";
import { pageHead, siteUrl } from "#/lib/site";
import { PanelPage } from "#/components/apps/viewport/Viewport";
import { ViewportPanel, type ExampleLink } from "#/components/apps/viewport/ViewportPanel";
import { viewDiagram } from "#/server/hr";

/** Stars and views that show what the diagram holds. */
const EXAMPLES: ExampleLink[] = [
  {
    label: "Within 10 parsecs",
    shows: "The Sun's nearest neighbors: nearly all faint red dwarfs",
    to: "/apps/hr",
    search: { d: "10" },
  },
  {
    label: "Naked-eye stars",
    shows: "The stars we see at night are the luminous few",
    to: "/apps/hr",
    search: { eye: true },
  },
  {
    label: "The white dwarfs, selected",
    shows: "Where they are in space, and how small",
    to: "/apps/hr",
    search: { sel: "-0.6,1.9,9.5,17.5", radii: true },
  },
  {
    label: "Betelgeuse",
    shows: "A red supergiant, far beyond the nearby stars",
    to: "/apps/hr",
    search: { q: "Betelgeuse" },
  },
  {
    label: "Rigel",
    shows: "A blue supergiant, tens of thousands of times the Sun's light",
    to: "/apps/hr",
    search: { q: "Rigel" },
  },
  {
    label: "Sirius",
    shows: "The brightest star in the night sky, on the main sequence",
    to: "/apps/hr",
    search: { q: "Sirius" },
  },
  {
    label: "Proxima Centauri",
    shows: "The nearest star: a red dwarf, like most",
    to: "/apps/hr",
    search: { q: "Proxima Centauri" },
  },
  {
    label: "Arcturus",
    shows: "A red giant",
    to: "/apps/hr",
    search: { q: "Arcturus" },
  },
  {
    label: "van Maanen's Star",
    shows: "The nearest white dwarf on its own",
    to: "/apps/hr",
    search: { q: "van Maanen's Star" },
  },
];

export const Route = createFileRoute("/apps/hr")({
  validateSearch: (search: Record<string, unknown>): HrSearch => parseSearch(search),
  // Only a searched star is loaded on the server. Filters, guides and the selection are
  // applied in the browser, to stars it has already.
  loaderDeps: ({ search }) => ({ q: search.q }),
  // A bare number is sent as the HIP or Gaia DR3 designation it stands for.
  loader: ({ deps }) => viewDiagram({ data: { q: deps.q && identifierOf(deps.q) } }),
  head: ({ loaderData }) => {
    const body = loaderData?.located?.body;
    // A star beyond the nearby-stars table is named by the object the search resolved to.
    const beyond = loaderData?.located?.object;
    const name =
      body && "data" in body
        ? body.metadata.center.object.canonical_name
        : beyond && "data" in beyond
          ? beyond.data.canonical_name
          : null;
    return pageHead({
      title: name ? `${name} | H–R diagram | Arcosmos` : "H–R diagram | Arcosmos",
      description: name
        ? `${name} on the Hertzsprung–Russell diagram of every star within about 100 parsecs of the Sun, by Gaia color and absolute magnitude.`
        : "An interactive Hertzsprung–Russell diagram of every star within about 100 parsecs of the Sun, with the sky's brightest stars and supergiants marked: filter by distance, find a star, and select a group to see where it lies in space.",
      // The same diagram whatever is searched, filtered or selected: one page.
      canonical: siteUrl("/apps/hr"),
    });
  },
  component: HrPage,
  errorComponent: HrError,
});

function HrPage() {
  const search = Route.useSearch();
  const result = Route.useLoaderData();
  const navigate = useNavigate();
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  return (
    <HrView
      search={search}
      onSearch={(patch) =>
        void navigate({
          to: "/apps/hr",
          search: (now) => ({ ...now, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
      result={result}
      pending={pending}
      examples={EXAMPLES}
    />
  );
}

function HrError({ error }: ErrorComponentProps) {
  const search = Route.useSearch();
  console.error(error);
  return (
    <PanelPage
      pending={false}
      panel={
        <ViewportPanel
          inline
          to="/apps/hr"
          q={search.q}
          pending={false}
          placeholder="Star name or Gaia/HIP ID"
          searchLabel="Star to find on the diagram"
          submitLabel="Find it"
          header={null}
        />
      }
    >
      <AppUnreachable app="H–R diagram" />
    </PanelPage>
  );
}
