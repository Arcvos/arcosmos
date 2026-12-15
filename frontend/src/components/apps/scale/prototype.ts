// The scale instrument's first prototype (dev only, /dev/scale): the size half of the
// scale-of-the-universe lab, from Earth to Betelgeuse, then Betelgeuse in the Sun's place,
// then out across the gulf to the nearest star. Scenes only: the lab's questions and wording
// belong to the lab, in the private repo.
import type { ChainQuery } from "#/server/scale";
import type { Scene } from "./chain";

/**
 * The chain's bodies by the names the API resolves: the row's smallest first, then the star
 * across the gulf, which is drawn at its distance from the Sun, off the row.
 */
export const PROTOTYPE_BODIES = [
  "Earth",
  "Jupiter",
  "Sun",
  "Arcturus",
  "Betelgeuse",
  "Proxima Centauri",
];

/** What the prototype's page asks for: its bodies, and the Sun's planets for their orbits. */
export const PROTOTYPE_CHAIN: ChainQuery = { bodies: PROTOTYPE_BODIES, orbits: "Sun" };

/** One stop of the prototype: what the camera frames, and its title in the panel. */
export interface ScaleScene {
  scene: Scene;
  title: string;
  /** What the gulf's ruler measures, written over it on the drawing. */
  ruler?: string;
}

export const PROTOTYPE_SCENES: ScaleScene[] = [
  { scene: { kind: "solo", body: 0 }, title: "Earth" },
  { scene: { kind: "pair", bodies: [0, 1] }, title: "Jupiter beside Earth" },
  { scene: { kind: "pair", bodies: [1, 2] }, title: "The Sun beside Jupiter" },
  { scene: { kind: "pair", bodies: [2, 3] }, title: "Arcturus beside the Sun" },
  { scene: { kind: "pair", bodies: [3, 4] }, title: "Betelgeuse beside Arcturus" },
  // Out to Jupiter's orbit, the first its surface falls short of.
  {
    scene: { kind: "orbits", body: 4, sun: 2, reach: "Jupiter" },
    title: "Betelgeuse in the Sun's place",
  },
  // The Sun back in its place, and Earth's orbit alone, filling the frame, measured: one au.
  {
    scene: { kind: "orbits", body: 2, sun: 2, reach: "Earth", mark: "Earth" },
    title: "The Earth–Sun distance",
  },
  {
    scene: { kind: "gulf", sun: 2, star: 5 },
    title: "The nearest star",
    ruler: "Distance to the nearest star",
  },
];
