import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { PROTOTYPE_CHAIN, PROTOTYPE_SCENES } from "#/components/apps/scale/prototype";
import { ScaleView } from "#/components/apps/scale/ScaleView";
import type { PageLink } from "#/components/labs/LabStep";
import type { LabShellInfo } from "#/components/labs/shell/route";
import { pageHead } from "#/lib/site";
import { viewChain, viewNeighbors } from "#/server/scale";

interface ScaleSearch {
  /** The scene, from 1; left out for the first. */
  scene?: number;
}

function sceneOf(raw: unknown) {
  const scene = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isInteger(scene) && scene > 1 && scene <= PROTOTYPE_SCENES.length
    ? scene
    : undefined;
}

/** The page of a scene, from 0: the first is the bare path. */
function sceneLink(index: number): PageLink {
  return { to: "/dev/scale", search: index > 0 ? { scene: index + 1 } : {} };
}

const SHELL: LabShellInfo = {
  title: "Scale of the universe",
  tag: "Prototype",
  exit: { link: { to: "/labs" }, label: "Labs" },
};

// The scale instrument's prototype, from Earth out to the whole Galaxy, in the labs' frame
// (routes/_lab.tsx): only under `vp dev`. Vite replaces `import.meta.env.DEV` with false in
// `vp build`, so a deployed site answers 404.
export const Route = createFileRoute("/_lab/dev/scale")({
  // Given as undefined, not left out: the router keeps an address's own value for a key that
  // isn't in the answer, so "?scene=abc" would reach the page.
  validateSearch: (search: Record<string, unknown>): ScaleSearch => ({
    scene: sceneOf(search.scene),
  }),
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
    return { labShell: SHELL };
  },
  // The chain's bodies, and the stars around the Sun its finale draws as its own.
  loader: async () => {
    const [chain, neighbors] = await Promise.all([
      viewChain({ data: PROTOTYPE_CHAIN }),
      viewNeighbors(),
    ]);
    return { chain, neighbors };
  },
  // A new scene changes only the camera: the bodies stay loaded.
  shouldReload: false,
  head: () =>
    pageHead({
      title: "Scale of the universe (prototype) | Arcosmos",
      description: "A development prototype of the scale of the universe lab.",
      noindex: true,
    }),
  component: ScalePrototype,
});

function ScalePrototype() {
  const { chain, neighbors } = Route.useLoaderData();
  const { scene = 1 } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <ScaleView
      chain={chain}
      neighbors={neighbors}
      scenes={PROTOTYPE_SCENES}
      scene={scene - 1}
      link={sceneLink}
      finish={{ link: SHELL.exit.link, label: "Done" }}
      onScene={(index) => void navigate({ search: index > 0 ? { scene: index + 1 } : {} })}
    />
  );
}
