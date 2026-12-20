// The Gaia map's movie mode: the camera tours the Gaia field on its own, a shot at a time,
// with nothing drawn but the stars and the sky. It travels the disk kiloparsecs around the
// Sun, through the places where Gaia's stars are (field/places.ts), and calls on the stars
// most people know (landmarks.ts) on the way. Each shot is one of the moves a reader makes with
// the controls, made slowly:
//
// - visit: fly to a place, on the same zoom-and-pan path a double-click takes (camera.ts,
//   flight), only slower: close by a landmark star, or a few hundred parsecs from a populated
//   region, so its clusters and associations fill the view;
// - orbit: circle the focus, rising or sinking a little and drifting in or out;
// - glide: travel through the stars the way the camera faces, low over the plane, turning to
//   face where it goes;
// - vista: pull back a kiloparsec or two and look across the disk, low over it.
//
// Two things shape where it goes, both from what the field looks like:
// - The stars are drawn by their light as seen from the camera, so the view is richest inside
//   the disk, looking along it. From far above the disk it's nearly black, so the camera stays
//   low over it, and no farther from its focus than HIGHEST. Flights rise less than a
//   double-click's to keep under it (FLIGHT_RHOS).
// - The tour spreads: each visit prefers a place far from those it has seen lately
//   (NOVELTY_PC), a hop of a few hundred parsecs to a couple of kiloparsecs away, so it ranges
//   over every direction and out to the field's far places rather than circling the Sun.
//
// A visit and a vista are each followed by an orbit, which also gives the field time to load
// the stars around. Every shot starts and ends at rest, eased, so one runs into the next
// without a jolt. Over them all the camera keeps turning slowly, as the map does on its own,
// so the picture never quite stops. A movie started from outside the field (the whole Milky
// Way in view) dives in to the Sun first.
import { flight, type Camera, type Flight } from "./camera";
import type { PopulatedField } from "./field/places";
import type { Scene } from "./map";
import type { Vec3 } from "#/components/apps/nearby/space";

/** Somewhere the movie flies to, in the map's frame, pc. */
export interface Place {
  at: Vec3;
  /** The nearest and farthest the camera views it from, pc. */
  view: readonly [number, number];
  /** A star (a landmark, or the Sun) rather than a region of the field. */
  star: boolean;
  /**
   * How much a visit to it counts for its stars around (field/places.ts, starsAround), against
   * the regions' median: more for a rich place, less for a thin one. 1 without a field.
   */
  richness: number;
}

/** What a movie tours. */
export interface MovieSet {
  /** The Sun's place on the map, where a movie from outside the field dives in. */
  home: Vec3;
  /** The Sun first, then the landmark stars, then the field's populated regions. */
  places: Place[];
}

/**
 * How near a star the camera comes, pc: close enough that it's the brightest in view. Farther
 * from the Sun, Gaia places only its more luminous stars, so the stars around it thin out and
 * it's viewed from farther, in proportion (STAR_VIEW_SHARE of its distance from the Sun).
 * Rigel, 260 pc away, is seen from 13 to 40 pc; Rho Cassiopeiae, 2.3 kpc away, from 110 to
 * 340.
 */
const STAR_VIEW = 12;
const STAR_VIEW_SHARE = 0.05;
/**
 * How near a region of the field the camera comes, pc: within its cube (field/places.ts,
 * PLACE_CELL_PC), looking through it. Farther from the Sun, from farther (REGION_VIEW_SHARE).
 */
const REGION_VIEW = 150;
const REGION_VIEW_SHARE = 0.1;
/** How much farther than its nearest view a place is viewed from, at most. */
const VIEW_RANGE = 3;
/** How far a vista pulls back, pc. */
const VISTA_VIEW = [900, 1_800] as const;
/** The nearest the camera comes to its focus, pc. */
export const LOWEST = 8;
/**
 * The farthest the camera goes from its focus, pc. Farther, high over the disk, the stars
 * are too far to see; the field also starts to give way to the model Galaxy at 3 kpc (map.ts,
 * fieldShown).
 */
export const HIGHEST = 1_800;

/**
 * Hops a visit prefers, pc from the focus: far enough to travel, near enough to fly low. One
 * shorter or longer counts less; one past HOP_FARTHEST isn't made, so the far places are
 * reached in steps.
 */
const HOP_SHORTEST = 200;
const HOP_LONGEST = 2_500;
const HOP_FARTHEST = 3_500;
/** A place within this of one visited lately, pc, counts less the nearer it is. */
const NOVELTY_PC = 1_200;
/** Places visited lately, remembered for NOVELTY_PC. */
const RECENT = 8;
/** How much a landmark star counts against a region, as a visit's place. */
const STAR_WEIGHT = 1.5;
/**
 * The least and most a place's stars weigh it (richness): by the square root of how many more
 * or fewer than the regions' median it has, so rich places are visited more without the tour
 * crowding toward the galactic center, where most of Gaia's stars are.
 */
const RICHNESS_MIN = 0.3;
const RICHNESS_MAX = 1.6;

/** The turn over every shot, radians per second, reached over the first DRIFT_RAMP seconds. */
const DRIFT = 0.035;
const DRIFT_RAMP = 4;
/** The opening orbit, seconds, when the movie starts in the field: short, to get going. */
const OPENING = 8;
/**
 * How much a flight pulls back to cross (camera.ts, flight), most first: the first whose
 * path stays within HIGHEST. A double-click's √2 rises about as high as the flight is long.
 */
const FLIGHT_RHOS = [Math.SQRT2, 1.2, 1, 0.8, 0.6];
/**
 * Seconds per unit of a flight's path (its length, van Wijk's S), and the shortest and longest
 * a flight takes: at this pace the view pans at most about half its width a second.
 */
const FLIGHT_PACE = 7;
const FLIGHT_MIN = 8;
const FLIGHT_MAX = 36;
/**
 * How fast a glide goes on average, in the camera's distances from its focus a second: twice
 * that at its fastest, mid-way, under the speed past which the field draws less (field/loader.ts,
 * SPEED_EASY).
 */
const GLIDE_SPEED = 0.22;
/**
 * The farthest a glide's camera is from its focus, and the longest it goes, pc: a glide after a
 * vista sinks into the field as it goes, rather than skimming over it from a vista's height.
 */
const GLIDE_HIGHEST = 700;
const GLIDE_LONGEST = 1_200;
/** A vista at least every this many shots. */
const VISTA_EVERY = 5;
/**
 * Pitch the movie keeps within, radians: never far below the plane, nor high above it, where
 * the view looks down on a disk too far away to show its stars.
 */
const PITCH_MIN = -0.25;
const PITCH_MAX = 0.6;
/** How far from the galactic plane the movie's focus goes, pc from the Sun's height. */
const HEIGHT_PC = 400;
/** How near a place the focus stays (populated), pc, or share of the place's distance from the Sun. */
const POPULATED_PC = 500;
const POPULATED_SHARE = 0.3;

/** A place, viewed from farther the farther it is from the Sun (STAR_VIEW, REGION_VIEW). */
function placeAt(at: Vec3, home: Vec3, star: boolean, richness = 1): Place {
  const fromSun = apart(at, home);
  const near = star
    ? Math.max(STAR_VIEW, STAR_VIEW_SHARE * fromSun)
    : Math.max(REGION_VIEW, REGION_VIEW_SHARE * fromSun);
  return { at: [...at], view: [near, near * VIEW_RANGE], star, richness };
}

/**
 * What a movie of the Gaia map tours: the Sun, the landmarks the map names (Sirius, Rigel,
 * Deneb, the Garnet Star), and the field's populated places (field/loader.ts, populated),
 * each weighed by the stars around it. Without a field, only the stars, weighed alike.
 */
export function movieSetOf(
  scene: Pick<Scene, "sun" | "landmarks">,
  field: PopulatedField | null,
): MovieSet {
  const { sun } = scene;
  const counts = (field?.places ?? []).map((p) => p.stars).sort((a, b) => a - b);
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  /** How much a place weighs for the stars around it: 1 where there's nothing to compare. */
  const richness = (stars: number) =>
    median > 0 ? clamp(Math.sqrt(stars / median), RICHNESS_MIN, RICHNESS_MAX) : 1;
  const starAt = (p: Vec3) => {
    const around = field?.starsAround([p[0] - sun[0], p[1] - sun[1], p[2] - sun[2]]);
    return placeAt(p, sun, true, around === undefined ? 1 : richness(around));
  };
  const places: Place[] = [starAt(sun)];
  for (const landmark of scene.landmarks ?? []) {
    const p = landmark.position;
    if (places.some((q) => apart(q.at, p) < 1)) continue;
    places.push(starAt(p));
  }
  for (const region of field?.places ?? []) {
    const at: Vec3 = [region.at[0] + sun[0], region.at[1] + sun[1], region.at[2] + sun[2]];
    places.push(placeAt(at, sun, false, richness(region.stars)));
  }
  return { home: [...sun], places };
}

export type ShotKind = "orbit" | "visit" | "glide" | "vista";

export interface Shot {
  kind: ShotKind;
  /** Seconds. */
  duration: number;
  /** The camera `t` seconds in. */
  at: (t: number) => Camera;
}

/** Smootherstep: 0 to 1, with no speed or acceleration at either end. */
function ease(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (6 * x - 15) + 10);
}

function clamp(x: number, min: number, max: number) {
  return Math.min(max, Math.max(min, x));
}

/** How far apart two places are, pc. */
function apart(a: Vec3, b: Vec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** The angle from `from` to `to`, the short way round. */
function turnBetween(from: number, to: number) {
  const turn = 2 * Math.PI;
  return ((((to - from) % turn) + turn * 1.5) % turn) - turn / 2;
}

/** A value between `low` and `high`, spread evenly on a log scale. */
function between(random: Random, [low, high]: readonly [number, number]) {
  return low * (high / low) ** random();
}

/** A small seeded random generator (mulberry32), so a movie can be replayed. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

/** One of `items`, each as likely as its weight, none of which is negative and some positive. */
function weighted<T>(items: readonly T[], weight: (item: T) => number, random: Random): T {
  const weights = items.map(weight);
  let pick = random() * weights.reduce((sum, w) => sum + w, 0);
  let last = 0;
  for (let i = 0; i < items.length; i++) {
    if (weights[i] <= 0) continue;
    last = i;
    pick -= weights[i];
    if (pick <= 0) return items[i];
  }
  // Rounding can leave a sliver over: the last that could be picked.
  return items[last];
}

/**
 * Whether `p` is among the places, rather than out where the field has few stars: within
 * POPULATED_PC of one, or POPULATED_SHARE of its distance from the Sun, since the farther
 * places lie farther apart.
 */
export function populated(set: MovieSet, p: Vec3) {
  if (Math.abs(p[2] - set.home[2]) > HEIGHT_PC * 1.5) return false;
  return set.places.some((place) => {
    const reach = Math.max(POPULATED_PC, POPULATED_SHARE * apart(place.at, set.home));
    return apart(place.at, p) <= reach;
  });
}

/** Circles the focus by a third of a radian to most of one, drifting in or out. */
export function orbit(from: Camera, random: Random, duration: number): Shot {
  const turn = (0.35 + 0.55 * random()) * (random() < 0.5 ? -1 : 1);
  const pitch = clamp(from.pitch + (random() - 0.5) * 0.4, PITCH_MIN, PITCH_MAX);
  const distance = clamp(from.distance * (0.75 + 0.6 * random()), LOWEST, HIGHEST);
  return {
    kind: "orbit",
    duration,
    at: (t) => {
      const e = ease(t / duration);
      return {
        focus: [...from.focus],
        yaw: from.yaw + turn * e,
        pitch: from.pitch + (pitch - from.pitch) * e,
        distance: from.distance * (distance / from.distance) ** e,
      };
    },
  };
}

/** The highest a flight's camera goes from its focus. */
function peak(path: Flight) {
  let most = 0;
  for (let i = 0; i <= 40; i++) most = Math.max(most, path.at(i / 40).distance);
  return most;
}

/**
 * A flight from one camera to another, as high as FLIGHT_RHOS lets it go and stay within
 * HIGHEST (or the higher end, diving in from outside), taking FLIGHT_PACE seconds per unit of
 * its length.
 */
function flown(kind: ShotKind, from: Camera, to: Camera): Shot {
  const ceiling = Math.max(HIGHEST, from.distance, to.distance) * 1.001;
  let path = flight(from, to, FLIGHT_RHOS[FLIGHT_RHOS.length - 1]);
  for (const rho of FLIGHT_RHOS) {
    const tried = flight(from, to, rho);
    if (peak(tried) <= ceiling) {
      path = tried;
      break;
    }
  }
  const duration = clamp(path.length * FLIGHT_PACE, FLIGHT_MIN, FLIGHT_MAX);
  return { kind, duration, at: (t) => path.at(t / duration) };
}

/** Flies to `place`, to view it at a new angle, from its nearer to its farther view. */
export function visit(from: Camera, place: Place, random: Random): Shot {
  return flown("visit", from, {
    focus: [...place.at],
    yaw: from.yaw + (random() - 0.5) * 1.6,
    pitch: -0.1 + 0.5 * random(),
    distance: between(random, place.view),
  });
}

/**
 * Pulls back a kiloparsec or two over the focus, or a region near it (a rich one more likely),
 * low over the disk: looking across it, its stars run together into the Milky Way. From high
 * above, the disk is too far to show its stars.
 */
export function vista(from: Camera, set: MovieSet, random: Random): Shot {
  const near = set.places.filter((p) => !p.star && apart(p.at, from.focus) < 1_500);
  const over = near.length ? weighted(near, (p) => p.richness, random).at : from.focus;
  return flown("vista", from, {
    focus: [...over],
    yaw: from.yaw + (random() - 0.5) * 1.2,
    pitch: 0.08 + 0.24 * random(),
    distance: between(random, VISTA_VIEW),
  });
}

/**
 * Travels 1.2 to 2.4 times the camera's distance the way it faces, along the plane, turning to
 * face where it goes, low over the plane and close enough that the stars stream past. Headed
 * out of the populated places, it turns toward the nearest place on the Sun's side instead.
 */
export function glide(from: Camera, set: MovieSet, random: Random): Shot {
  // The camera looks along -(cos yaw, sin yaw) in the plane.
  let heading = from.yaw + Math.PI + (random() - 0.5) * 0.8;
  const distance = clamp(from.distance * (0.8 + 0.4 * random()), LOWEST, GLIDE_HIGHEST);
  let length = Math.min(GLIDE_LONGEST, distance * (1.2 + 1.2 * random()));
  const f = from.focus;
  const height = set.home[2];
  const endOf = (): Vec3 => [
    f[0] + Math.cos(heading) * length,
    f[1] + Math.sin(heading) * length,
    clamp(f[2] + (random() - 0.5) * 0.2 * length, height - HEIGHT_PC, height + HEIGHT_PC),
  ];
  let end = endOf();
  if (!populated(set, end)) {
    // Toward the nearest place half a glide away or more, no farther from the Sun, or home.
    const fromHome = apart(f, set.home);
    const ahead = set.places
      .filter((p) => apart(p.at, f) >= length * 0.5 && apart(p.at, set.home) <= fromHome)
      .sort((a, b) => apart(a.at, f) - apart(b.at, f))[0];
    const to = ahead?.at ?? set.home;
    heading = Math.atan2(to[1] - f[1], to[0] - f[0]) + (random() - 0.5) * 0.3;
    length = Math.min(length, Math.hypot(to[0] - f[0], to[1] - f[1]));
    end = endOf();
  }
  const yaw = turnBetween(from.yaw, heading - Math.PI);
  const pitch = 0.04 + 0.26 * random();
  // Paced by the nearer of its two distances; turning back, it takes long enough to turn at
  // most a quarter radian a second.
  const pace = Math.min(from.distance, distance) * GLIDE_SPEED;
  const duration = clamp(Math.max(length / pace, 7.5 * Math.abs(yaw)), 10, 24);
  return {
    kind: "glide",
    duration,
    at: (t) => {
      const e = ease(t / duration);
      return {
        focus: [f[0] + (end[0] - f[0]) * e, f[1] + (end[1] - f[1]) * e, f[2] + (end[2] - f[2]) * e],
        yaw: from.yaw + yaw * e,
        pitch: from.pitch + (pitch - from.pitch) * e,
        distance: from.distance * (distance / from.distance) ** e,
      };
    },
  };
}

/** How far the slow turn over every shot has turned the camera `time` seconds in. */
export function driftAt(time: number) {
  return time < DRIFT_RAMP
    ? (DRIFT * time * time) / (2 * DRIFT_RAMP)
    : DRIFT * (time - DRIFT_RAMP / 2);
}

/**
 * How much a visit from `focus` counts for `place`: most for a hop of HOP_SHORTEST to
 * HOP_LONGEST, a place far from those seen lately (so the tour spreads), and a rich one; none
 * past HOP_FARTHEST.
 */
function visitWeight(place: Place, focus: Vec3, seen: readonly Vec3[]) {
  const hop = apart(place.at, focus);
  if (hop > HOP_FARTHEST) return 0;
  const nearest = Math.min(hop, ...seen.map((p) => apart(place.at, p)));
  return (
    (hop < HOP_SHORTEST ? 0.1 : hop > HOP_LONGEST ? 0.3 : 1) *
    clamp(nearest / NOVELTY_PC, 0.02, 1) *
    (place.star ? STAR_WEIGHT : 1) *
    place.richness
  );
}

/**
 * A movie starting from `start`: the camera at any time, seconds since it began, asked in
 * order. `setOf` gives what it tours, asked again for each shot, since the field's places and
 * landmarks arrive as the field loads. Shots follow one another as each ends, so the same
 * seed and places make the same movie.
 */
export function movie(setOf: () => MovieSet, start: Camera, seed: number) {
  const random = seeded(seed);
  const direction = random() < 0.5 ? -1 : 1;
  /** The places visited lately, the latest last. */
  const seen: Vec3[] = [];
  const first = setOf();
  // From outside the field, dive in to the Sun; in it, look around.
  const outside = start.distance > HIGHEST * 1.5 || !populated(first, start.focus);
  let shot = outside
    ? visit(start, first.places[0] ?? placeAt(first.home, first.home, true), random)
    : orbit(start, random, OPENING);
  if (outside) seen.push([...first.home]);
  let begun = 0;
  let sinceVista = 0;
  /** The kinds of the shots so far, for tests. */
  const kinds: ShotKind[] = [shot.kind];
  /** The places visited so far, in order, for tests. */
  const visited: Vec3[] = outside ? [[...first.home]] : [];

  /**
   * The shot after one of kind `after`, from where it ended. A flight lands on a place, so an
   * orbit looks around it. Otherwise a visit more often than not, a vista now and then (and
   * at least every VISTA_EVERY shots), and a glide.
   */
  function next(from: Camera, after: ShotKind): Shot {
    if (after === "visit") return orbit(from, random, 12 + 4 * random());
    if (after === "vista") return orbit(from, random, 14 + 4 * random());
    const set = setOf();
    if (sinceVista >= VISTA_EVERY) return vista(from, set, random);
    const roll = random();
    if (roll < 0.55) {
      const choices = set.places.filter((p) => visitWeight(p, from.focus, seen) > 0);
      if (choices.length) {
        const place = weighted(choices, (p) => visitWeight(p, from.focus, seen), random);
        seen.push([...place.at]);
        if (seen.length > RECENT) seen.shift();
        visited.push([...place.at]);
        return visit(from, place, random);
      }
    }
    if (roll >= 0.88 && sinceVista >= 2) return vista(from, set, random);
    return glide(from, set, random);
  }

  return {
    kinds,
    visited,
    /** The camera `time` seconds into the movie. */
    at(time: number): Camera {
      while (time - begun >= shot.duration) {
        const end = shot.at(shot.duration);
        begun += shot.duration;
        sinceVista = shot.kind === "vista" ? 0 : sinceVista + 1;
        shot = next(end, shot.kind);
        kinds.push(shot.kind);
      }
      const camera = shot.at(time - begun);
      return { ...camera, yaw: camera.yaw + direction * driftAt(time) };
    },
  };
}
