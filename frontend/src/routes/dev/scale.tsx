import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { PROTOTYPE_BODIES, PROTOTYPE_SCENES } from "#/components/apps/scale/prototype";
import { ScaleView } from "#/components/apps/scale/ScaleView";
import { pageHead } from "#/lib/site";
import { viewChain } from "#/server/scale";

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

// The scale instrument's prototype, from Earth to Betelgeuse: only under `vp dev`. Vite
// replaces `import.meta.env.DEV` with false in `vp build`, so a deployed site answers 404.
export const Route = createFileRoute("/dev/scale")({
  validateSearch: (search: Record<string, unknown>): ScaleSearch => {
    const scene = sceneOf(search.scene);
    return scene !== undefined ? { scene } : {};
  },
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  loader: () => viewChain({ data: PROTOTYPE_BODIES }),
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
  const chain = Route.useLoaderData();
  const { scene = 1 } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <ScaleView
      chain={chain}
      scenes={PROTOTYPE_SCENES}
      scene={scene - 1}
      onScene={(index) =>
        void navigate({
          search: index > 0 ? { scene: index + 1 } : {},
          resetScroll: false,
        })
      }
    />
  );
}
