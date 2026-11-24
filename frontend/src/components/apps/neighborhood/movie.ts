// The neighborhood map's movie mode: the camera directs itself around the stars, a shot at a
// time, with nothing drawn but the stars and the sky. Each shot is one of the moves a reader
// makes with the controls, made slowly:
//
// - visit: fly to a star worth seeing (a popular one, or the map's center) on the same
//   zoom-and-pan path a double-click takes (camera.ts, flight), only slower;
// - orbit: circle the focus, rising or sinking a little and drifting in or out;
// - glide: travel through the stars the way the camera faces, low over the plane, turning to
//   face where it goes;
// - vista: pull back over the field and look down through it.
//
// The camera stays among the stars, at most a few times the nearest the map allows from its
// focus (FARTHEST). Seen from outside, every star in the table runs together into one bright
// ball (the crowd's look, starlayer/crowd.ts), so a movie that starts out there dives in first,
// to the map's center.
//
// A visit and a vista are each followed by an orbit. Every shot starts and ends at rest, eased,
// so one runs into the next without a jolt. Over them all the camera keeps turning slowly, as
// the map does on its own, so the picture never quite stops.
import { flight, zoomLimits, type Camera } from "./camera";
import type { Scene } from "./map";
import type { Vec3 } from "./stars";

/** What a movie roams: places in the map's frame, parsecs. */
export interface MovieSet {
  /** Where the stars are: their middle, and how far from it they reach. */
  middle: Vec3;
  reach: number;
  /** Stars worth flying to, the first the map's center, where a movie from outside dives. */
  sights: Vec3[];
  /** The nearest the camera comes to its focus (camera.ts, zoomLimits). */
  near: number;
}

/**
 * What a movie of the map's stars roams: all of them, around the Sun out to the table's
 * reach, when the scene holds every star ("All"), else the searched sphere. Its sights are
 * the map's center and the popular stars (names.ts): Sirius, Vega, Arcturus and the like.
 */
export function movieSetOf(scene: Pick<Scene, "stars" | "bulk" | "sun" | "radiusPc">): MovieSet {
  const popular = [...scene.stars.filter((s) => s.popular), ...(scene.bulk?.popular ?? [])];
  return {
    middle: scene.bulk ? [...scene.sun] : [0, 0, 0],
    reach: scene.radiusPc,
    sights: [[0, 0, 0], ...popular.map((s) => s.position)],
    near: zoomLimits(scene.radiusPc).min,
  };
}

export type ShotKind = "orbit" | "visit" | "glide" | "vista";

export interface Shot {
  kind: ShotKind;
  /** Seconds. */
  duration: number;
  /** The camera `t` seconds in. */
  at: (t: number) => Camera;
}

/** The turn over every shot, radians per second, reached over the first DRIFT_RAMP seconds. */
const DRIFT = 0.035;
const DRIFT_RAMP = 4;
/** The opening orbit, seconds, when the movie starts among the stars: short, to get going. */
const OPENING = 8;
/**
 * The farthest the camera goes from its focus, in multiples of the nearest: about 48 pc
 * among every star, where the field is still stars and not yet a glow.
 */
const FARTHEST = 4.5;
/**
 * How much a flight pulls back to cross (camera.ts, flight): less than a double-click's √2,
 * which over 90 pc would rise to 160 pc, out of the stars to where they run together. At
 * 0.6 it stays within FARTHEST.
 */
const FLIGHT_RHO = 0.6;
/**
 * Seconds per unit of a flight's path (its length, van Wijk's S), and the longest a flight
 * takes. Crossing low, the view pans faster for its length than a high crossing does: at this
 * pace it pans at most about a view's width a second.
 */
const FLIGHT_PACE = 7;
const FLIGHT_MAX = 24;
/** A vista at least every this many shots. */
const VISTA_EVERY = 5;
/** Sights visited lately, not visited again yet. */
const RECENT = 8;
/** Pitch the movie keeps within, radians: never straight down, and never far below the plane. */
const PITCH_MIN = -0.3;
const PITCH_MAX = 0.9;

/** Smootherstep: 0 to 1, with no speed or acceleration at either end. */
function ease(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (6 * x - 15) + 10);
}

function clamp(x: number, min: number, max: number) {
  return Math.min(max, Math.max(min, x));
}

/** The angle from `from` to `to`, the short way round. */
function turnBetween(from: number, to: number) {
  const turn = 2 * Math.PI;
  return ((((to - from) % turn) + turn * 1.5) % turn) - turn / 2;
}

/** The farthest the movie takes the camera from its focus. */
export function farthest(set: MovieSet) {
  return set.near * FARTHEST;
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

/** Circles the focus by a third of a radian to most of one, drifting in or out. */
export function orbit(from: Camera, set: MovieSet, random: Random, duration: number): Shot {
  const turn = (0.35 + 0.55 * random()) * (random() < 0.5 ? -1 : 1);
  const pitch = clamp(from.pitch + (random() - 0.5) * 0.5, PITCH_MIN, PITCH_MAX);
  const distance = clamp(from.distance * (0.75 + 0.6 * random()), set.near, farthest(set));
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

/**
 * A flight from one camera to another on a lower path (FLIGHT_RHO), so the camera stays among
 * the stars as it crosses them, taking FLIGHT_PACE seconds per unit of its length: from 8 s
 * to FLIGHT_MAX.
 */
function flown(kind: ShotKind, from: Camera, to: Camera): Shot {
  const path = flight(from, to, FLIGHT_RHO);
  const duration = clamp(path.length * FLIGHT_PACE, 8, FLIGHT_MAX);
  return { kind, duration, at: (t) => path.at(t / duration) };
}

/** Flies to orbit `sight`, from close up to twice as far, at a new angle. */
export function visit(from: Camera, set: MovieSet, random: Random, sight: Vec3): Shot {
  return flown("visit", from, {
    focus: [...sight],
    yaw: from.yaw + (random() - 0.5) * 1.6,
    pitch: PITCH_MIN + 0.2 + (PITCH_MAX - PITCH_MIN - 0.35) * random(),
    distance: set.near * (1.1 + 0.9 * random()),
  });
}

/**
 * Pulls back as far as the movie goes, over a point within half the reach of the middle,
 * looking down through the field from well above the plane.
 */
export function vista(from: Camera, set: MovieSet, random: Random): Shot {
  const off = () => (random() - 0.5) * set.reach;
  return flown("vista", from, {
    focus: [set.middle[0] + off(), set.middle[1] + off(), set.middle[2] + off() * 0.3],
    yaw: from.yaw + (random() - 0.5) * 1.2,
    pitch: 0.3 + 0.5 * random(),
    distance: farthest(set) * (0.75 + 0.25 * random()),
  });
}

/**
 * Travels a third to two thirds of the set's reach (35 to 70 pc among every star) the way
 * the camera faces, along the plane, turning to face where it goes, low over the plane and
 * close enough that the stars stream past. Headed out of the set, it turns back toward the
 * middle.
 */
export function glide(from: Camera, set: MovieSet, random: Random): Shot {
  // The camera looks along -(cos yaw, sin yaw) in the plane.
  let heading = from.yaw + Math.PI + (random() - 0.5) * 0.8;
  let length = set.reach * (0.35 + 0.35 * random());
  const f = from.focus;
  const endOf = (): Vec3 => [
    f[0] + Math.cos(heading) * length,
    f[1] + Math.sin(heading) * length,
    clamp(
      f[2] + (random() - 0.5) * 10,
      set.middle[2] - set.reach * 0.5,
      set.middle[2] + set.reach * 0.5,
    ),
  ];
  let end = endOf();
  const outside = (p: Vec3) =>
    Math.hypot(p[0] - set.middle[0], p[1] - set.middle[1], p[2] - set.middle[2]) > set.reach * 0.8;
  if (outside(end)) {
    const toMiddle = Math.atan2(set.middle[1] - f[1], set.middle[0] - f[0]);
    heading = toMiddle + (random() - 0.5) * 0.6;
    length = Math.min(
      length,
      Math.hypot(set.middle[0] - f[0], set.middle[1] - f[1]) + set.reach * 0.3,
    );
    end = endOf();
  }
  const yaw = turnBetween(from.yaw, heading - Math.PI);
  const pitch = 0.04 + 0.26 * random();
  const distance = clamp(set.near * (1.4 + random()), set.near, farthest(set));
  // 3 pc a second among every star, a reach every 33 seconds: at its fastest, mid-way, the
  // stars at the focus cross about half the view a second. Turning back toward the middle,
  // it takes long enough to turn at most a quarter radian a second.
  const duration = clamp(Math.max(length / (set.reach * 0.03), 7.5 * Math.abs(yaw)), 10, 24);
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
 * A movie starting from `start`: the camera at any time, seconds since it began, asked in
 * order. Shots follow one another as each ends, so the same seed and set make the same movie.
 */
export function movie(set: MovieSet, start: Camera, seed: number) {
  const random = seeded(seed);
  const direction = random() < 0.5 ? -1 : 1;
  const recent: number[] = [];
  // From outside the stars, dive in to the map's center first; among them, look around.
  let shot =
    start.distance > farthest(set) * 1.2 && set.sights.length > 0
      ? visit(start, set, random, set.sights[0])
      : orbit(start, set, random, OPENING);
  let begun = 0;
  let sinceVista = 0;
  /** The kinds of the shots so far, for tests. */
  const kinds: ShotKind[] = [shot.kind];

  /**
   * A sight not visited lately, preferring those 0.15 to 0.6 of the reach from the focus
   * (15 to 60 pc among every star): far enough to travel, near enough to fly low.
   */
  function sightFrom(focus: Vec3) {
    const choices = set.sights.flatMap((p, i) => {
      if (recent.includes(i)) return [];
      const d = Math.hypot(p[0] - focus[0], p[1] - focus[1], p[2] - focus[2]);
      return [{ i, weight: d >= set.reach * 0.15 && d <= set.reach * 0.6 ? 1 : 0.1 }];
    });
    const total = choices.reduce((sum, c) => sum + c.weight, 0);
    if (total === 0) return null;
    let pick = random() * total;
    for (const c of choices) {
      pick -= c.weight;
      if (pick <= 0) return c.i;
    }
    return choices[choices.length - 1].i;
  }

  /**
   * The shot after one of kind `after`, from where it ended. A flight lands on a star or over
   * the field, so an orbit looks around it. Otherwise a visit half the time, a vista now and
   * then (and at least every VISTA_EVERY shots), and a glide.
   */
  function next(from: Camera, after: ShotKind): Shot {
    if (after === "visit") return orbit(from, set, random, 12 + 4 * random());
    if (after === "vista") return orbit(from, set, random, 14 + 4 * random());
    if (sinceVista >= VISTA_EVERY) return vista(from, set, random);
    const roll = random();
    if (roll < 0.5) {
      const i = sightFrom(from.focus);
      if (i !== null) {
        recent.push(i);
        if (recent.length > Math.min(RECENT, set.sights.length - 1)) recent.shift();
        return visit(from, set, random, set.sights[i]);
      }
    }
    if (roll >= 0.85 && sinceVista >= 2) return vista(from, set, random);
    return glide(from, set, random);
  }

  return {
    kinds,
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
