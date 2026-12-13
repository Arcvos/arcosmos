import { useEffect, useRef, useState } from "react";
import type { ApiCall } from "#/components/apps/ApiCallsSheet";
import { viewSolarSystem } from "#/server/system";
import { diagramPlanet } from "./orbits";
import type { OverlayOrbit } from "./zone";

type SolarState =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "done"; orbits: OverlayOrbit[]; call: ApiCall }
  | { status: "error"; message: string };

/**
 * The Sun's planets' orbits, asked for the first time `wanted` is true and kept for the
 * page's life: the viewer draws them over another system when a reader asks.
 */
export function useSolarSystem(wanted: boolean): SolarState {
  const [state, setState] = useState<SolarState>({ status: "idle" });
  const asked = useRef(false);

  useEffect(() => {
    if (!wanted || asked.current) return;
    asked.current = true;
    setState({ status: "pending" });
    viewSolarSystem()
      .then((body) => {
        const call: ApiCall = { label: "The Sun's planets", path: "/objects/Sun/system", body };
        if ("error" in body) {
          asked.current = false;
          setState({ status: "error", message: body.error.message });
          return;
        }
        const planets = body.data.stars.flatMap((s) => s.planets);
        const orbits = planets.flatMap((p) => {
          const d = diagramPlanet(p);
          return d ? [{ id: d.id, name: d.name, a: d.a, e: d.e }] : [];
        });
        setState({ status: "done", orbits, call });
      })
      .catch((err: unknown) => {
        console.error(err);
        asked.current = false;
        setState({ status: "error", message: "The app couldn't reach the Arcosmos API." });
      });
  }, [wanted]);

  return state;
}
