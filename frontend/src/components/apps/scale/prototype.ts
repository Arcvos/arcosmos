// The scale instrument's scenes, dev only so far: from Earth to Betelgeuse, then Betelgeuse in
// the Sun's place, then the planets out to Neptune, then out across the gulf to the nearest
// star, and from there out to the whole Galaxy. /dev/scale plays them all with no questions;
// the lab's activities ask about them, a step naming its scene by its id (lab.ts). Their
// questions and wording belong to the lab, in the private repo.
import type { ChainQuery } from "#/server/scale";
import type { Scene } from "./chain";
import type { FinaleStage } from "./finale";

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
] as const;

/** A body of the chain, by the name it was asked for by. */
export type BodyName = (typeof PROTOTYPE_BODIES)[number];

/** What the prototype's page asks for: its bodies, and the Sun's planets for their orbits. */
export const PROTOTYPE_CHAIN: ChainQuery = { bodies: [...PROTOTYPE_BODIES], orbits: "Sun" };

/**
 * The finale (finale.ts), drawn by the Gaia viewer's renderer: the Sun and `star` (a body of
 * the chain, the one across the gulf) among the stars (`near`); then every star around them,
 * out to the whole Galaxy, measured (`galaxy`); or the Gaia viewer itself, to explore
 * (`explore`). It follows the chain's scenes.
 */
export interface FinaleScene {
  kind: "finale";
  stage: FinaleStage;
  star: number;
}

/** Every scene's id, in order: an activity's step names its scene by one, as its URL does. */
export const SCENE_IDS = [
  "earth",
  "jupiter",
  "sun",
  "arcturus",
  "betelgeuse",
  "suns-place",
  "planets",
  "nearest-star",
  "among-stars",
  "galaxy",
  "explore",
] as const;

export type SceneId = (typeof SCENE_IDS)[number];

/** One stop of the prototype: what the camera frames, and its title in the panel. */
export interface ScaleScene {
  id: SceneId;
  scene: Scene | FinaleScene;
  title: string;
  /** What the gulf's ruler measures, written over it on the drawing. */
  ruler?: string;
}

/** A stop of the chain's own, which its canvas draws (ChainCanvas). */
export interface ChainStop extends ScaleScene {
  scene: Scene;
}

/** The chain's scenes, from Earth out across the gulf. */
export const PROTOTYPE_CHAIN_SCENES: ChainStop[] = [
  { id: "earth", scene: { kind: "solo", body: 0 }, title: "Earth" },
  { id: "jupiter", scene: { kind: "pair", bodies: [0, 1] }, title: "Jupiter beside Earth" },
  { id: "sun", scene: { kind: "pair", bodies: [1, 2] }, title: "The Sun beside Jupiter" },
  { id: "arcturus", scene: { kind: "pair", bodies: [2, 3] }, title: "Arcturus beside the Sun" },
  {
    id: "betelgeuse",
    scene: { kind: "pair", bodies: [3, 4] },
    title: "Betelgeuse beside Arcturus",
  },
  // Out to Jupiter's orbit, the first its surface falls short of.
  {
    id: "suns-place",
    scene: { kind: "orbits", body: 4, sun: 2, reach: "Jupiter" },
    title: "Betelgeuse in the Sun's place",
  },
  // The Sun back in its place, and every planet's orbit, out to Neptune's, measured in km.
  {
    id: "planets",
    scene: { kind: "orbits", body: 2, sun: 2, reach: "Neptune", mark: "Neptune" },
    title: "The Solar System's planets",
  },
  {
    id: "nearest-star",
    scene: { kind: "gulf", sun: 2, star: 5 },
    title: "The nearest star",
    ruler: "Distance to the nearest star",
  },
];

export const PROTOTYPE_SCENES: ScaleScene[] = [
  ...PROTOTYPE_CHAIN_SCENES,
  // The Sun and Proxima as the Gaia viewer draws them; then every star around, out to the
  // whole Galaxy, measured; then the Gaia viewer to explore.
  {
    id: "among-stars",
    scene: { kind: "finale", stage: "near", star: 5 },
    title: "Among the stars",
  },
  { id: "galaxy", scene: { kind: "finale", stage: "galaxy", star: 5 }, title: "Our galaxy" },
  {
    id: "explore",
    scene: { kind: "finale", stage: "explore", star: 5 },
    title: "Explore the galaxy",
  },
];

/** Where a scene is among them, from 0. */
export function sceneIndexOf(id: SceneId) {
  return SCENE_IDS.indexOf(id);
}

/** Whether a scene is the finale's, which the chain's canvas doesn't draw. */
export function isFinale(scene: Scene | FinaleScene): scene is FinaleScene {
  return scene.kind === "finale";
}
