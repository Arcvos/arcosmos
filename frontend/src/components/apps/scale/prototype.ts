// The scale instrument's first prototype (dev only, /dev/scale): the size half of the
// scale-of-the-universe lab, from Earth to Betelgeuse, then Betelgeuse in the Sun's place.
// Scenes only: the lab's questions and wording belong to the lab, in the private repo.
import type { ChainQuery } from "#/server/scale";
import type { Scene } from "./chain";

/** The chain's bodies, smallest first, by the names the API resolves. */
export const PROTOTYPE_BODIES = ["Earth", "Jupiter", "Sun", "Arcturus", "Betelgeuse"];

/** What the prototype's page asks for: its bodies, and the Sun's planets for their orbits. */
export const PROTOTYPE_CHAIN: ChainQuery = { bodies: PROTOTYPE_BODIES, orbits: "Sun" };

/** One stop of the prototype: what the camera frames, and its title in the panel. */
export interface ScaleScene {
  scene: Scene;
  title: string;
}

export const PROTOTYPE_SCENES: ScaleScene[] = [
  { scene: { kind: "solo", body: 0 }, title: "Earth" },
  { scene: { kind: "pair", bodies: [0, 1] }, title: "Jupiter beside Earth" },
  { scene: { kind: "pair", bodies: [1, 2] }, title: "The Sun beside Jupiter" },
  { scene: { kind: "pair", bodies: [2, 3] }, title: "Arcturus beside the Sun" },
  { scene: { kind: "pair", bodies: [3, 4] }, title: "Betelgeuse beside Arcturus" },
  // Out to Jupiter's orbit, the first its surface falls short of.
  { scene: { kind: "orbits", body: 4, reach: "Jupiter" }, title: "Betelgeuse in the Sun's place" },
];
