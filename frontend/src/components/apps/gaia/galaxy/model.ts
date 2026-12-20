// The Milky Way the Gaia map draws around its stars. Nobody has a picture of
// the Galaxy from outside, so beyond the real sky (the Gaia map, renderer.ts) this is a
// model: measured where measurements exist, illustrative where they don't.
//
// - The Sun is R0 = 8.15 kpc from the center, as Reid et al. (2019) fit and assume for their
//   arms, so the arms sit where their parallaxes put them relative to the Sun. It is 20.8 pc
//   above the midplane (Bennett & Bovy 2019).
// - The spiral arms are Reid et al.'s log-periodic fits to maser parallaxes (their Table 2),
//   over the azimuths their data covers. Past that each of the four arms continues, nearly
//   as bright, at one pitch (WIND), in to the bar and out to the disk's edge, so the far
//   side of the Galaxy winds out as the near side does; those parts are illustrative.
// - The bar is 5 kpc in half-length, at 27° to the line from the Sun to the center, its near
//   end at positive longitudes (Bland-Hawthorn & Gerhard 2016), as is the disk's 2.6 kpc
//   scale length.
//
// The frame here is in kiloparsecs, centered on the galactic center, with axes parallel to
// galactic coordinates, as the map's are (stars.ts): x from the Sun toward the center
// (l = 0), y toward l = 90° (the way the Galaxy turns at the Sun), z toward the north
// galactic pole. Galactocentric azimuth β, as Reid et al. define it, is 0 toward the Sun and
// grows in the direction of rotation, so a point at radius R and azimuth β is
// (−R cos β, R sin β).
import type { Vec3 } from "#/components/apps/nearby/space";

/** The Sun's distance from the galactic center, kpc (Reid et al. 2019). */
export const R0 = 8.15;
/** The Sun's height above the galactic midplane, kpc (Bennett & Bovy 2019). */
export const Z_SUN = 0.0208;
/** The Sun in the model's frame, kpc. */
export const SUN: Vec3 = [-R0, 0, Z_SUN];

/** The bar's half-length, kpc, and its angle from the Sun–center line, degrees (near end at l > 0). */
export const BAR = { halfLength: 5.0, angle: 27 };
/** The disk's exponential scale length, kpc. */
export const DISK_SCALE_LENGTH = 2.6;

const RAD = Math.PI / 180;

/** A point of the model's frame in the map's: parsecs, from the map's center, given the Sun's place on the map. */
export function modelToMap(p: Vec3, sun: Vec3): Vec3 {
  return [
    (p[0] - SUN[0]) * 1000 + sun[0],
    (p[1] - SUN[1]) * 1000 + sun[1],
    (p[2] - SUN[2]) * 1000 + sun[2],
  ];
}

/** A point of the map in the model's frame: the inverse of modelToMap. */
export function mapToModel(p: Vec3, sun: Vec3): Vec3 {
  return [
    (p[0] - sun[0]) / 1000 + SUN[0],
    (p[1] - sun[1]) / 1000 + SUN[1],
    (p[2] - sun[2]) / 1000 + SUN[2],
  ];
}

/** A point in the galactic plane at radius R, kpc, and azimuth β, degrees. */
export function planePoint(radius: number, betaDeg: number): Vec3 {
  return [-radius * Math.cos(betaDeg * RAD), radius * Math.sin(betaDeg * RAD), 0];
}

/** One arm as Reid et al. (2019, Table 2) fit it: ln(R / R_kink) = −(β − β_kink) tan ψ. */
export interface ReidArm {
  name: string;
  /** The azimuths their parallaxes cover, degrees. */
  betaMin: number;
  betaMax: number;
  betaKink: number;
  /** kpc. */
  rKink: number;
  /** Pitch angle at and below the kink, and above it, degrees. */
  pitchBelow: number;
  pitchAbove: number;
  /** Gaussian 1σ width at the kink, kpc. */
  width: number;
}

/** Reid et al. 2019, Table 2, as published. */
export const REID_ARMS = {
  threeKpc: {
    name: "3-kpc Arm",
    betaMin: 15,
    betaMax: 18,
    betaKink: 15,
    rKink: 3.52,
    pitchBelow: -4.2,
    pitchAbove: -4.2,
    width: 0.18,
  },
  norma: {
    name: "Norma Arm",
    betaMin: 5,
    betaMax: 54,
    betaKink: 18,
    rKink: 4.46,
    pitchBelow: -1.0,
    pitchAbove: 19.5,
    width: 0.14,
  },
  scutumCentaurus: {
    name: "Scutum–Centaurus Arm",
    betaMin: 0,
    betaMax: 104,
    betaKink: 23,
    rKink: 4.91,
    pitchBelow: 14.1,
    pitchAbove: 12.1,
    width: 0.23,
  },
  sagittariusCarina: {
    name: "Sagittarius–Carina Arm",
    betaMin: 2,
    betaMax: 97,
    betaKink: 24,
    rKink: 6.04,
    pitchBelow: 17.1,
    pitchAbove: 1.0,
    width: 0.27,
  },
  local: {
    name: "Local Arm",
    betaMin: -8,
    betaMax: 34,
    betaKink: 9,
    rKink: 8.26,
    pitchBelow: 11.4,
    pitchAbove: 11.4,
    width: 0.31,
  },
  perseus: {
    name: "Perseus Arm",
    betaMin: -23,
    betaMax: 115,
    betaKink: 40,
    rKink: 8.87,
    pitchBelow: 10.3,
    pitchAbove: 8.7,
    width: 0.35,
  },
  outer: {
    name: "Outer Arm",
    betaMin: -16,
    betaMax: 71,
    betaKink: 18,
    rKink: 12.24,
    pitchBelow: 3.0,
    pitchAbove: 9.4,
    width: 0.65,
  },
} satisfies Record<string, ReidArm>;

/** An arm's radius at azimuth β (degrees), kpc, on Reid et al.'s fit. */
export function armRadius(arm: ReidArm, betaDeg: number) {
  const pitch = betaDeg <= arm.betaKink ? arm.pitchBelow : arm.pitchAbove;
  return arm.rKink * Math.exp(-(betaDeg - arm.betaKink) * RAD * Math.tan(pitch * RAD));
}

/**
 * Gaussian 1σ arm width at radius R, kpc: Reid et al.'s fit across all arms, 336 pc at
 * 8.15 kpc growing 36 pc per kpc, kept within reason at the extremes.
 */
export function armWidth(radius: number) {
  return Math.min(0.7, Math.max(0.12, 0.336 + 0.036 * (radius - 8.15)));
}

/**
 * A stretch of log spiral, R = anchorR · exp(−(β − anchorBeta) tan ψ), over
 * from ≤ β < to (degrees). The shader draws a band around each.
 */
export interface ArmPiece {
  arm: string;
  from: number;
  to: number;
  anchorBeta: number;
  anchorR: number;
  pitch: number;
  /** 1 where Reid et al.'s data covers the arm, less where it is continued past it. */
  strength: number;
  /** Degrees over which the band fades in from `from` and out toward `to`; 0 for none. */
  taperFrom: number;
  taperTo: number;
}

export function pieceRadius(piece: ArmPiece, betaDeg: number) {
  return (
    piece.anchorR * Math.exp(-(betaDeg - piece.anchorBeta) * RAD * Math.tan(piece.pitch * RAD))
  );
}

/** The azimuth at which a log spiral through (anchorBeta, anchorR) reaches `radius`, degrees. */
function betaAtRadius(anchorBeta: number, anchorR: number, pitch: number, radius: number) {
  return anchorBeta - Math.log(radius / anchorR) / Math.tan(pitch * RAD) / RAD;
}

/**
 * How bright a continuation is, against the measured stretch: nearly as bright, so the far
 * side, which nobody has mapped, reads as the same spiral as the near.
 */
const CONTINUED = 0.9;

/**
 * Every arm is continued past its data at one pitch, degrees: inward until it reaches the
 * bar's reach and outward to the disk's edge, kpc. At one pitch the arms keep their spacing
 * as they wind round the far side, as a grand-design spiral's do, so it is as full as the
 * near. It is about the pitch that joins Norma to the Outer arm a turn later
 * (normaOuterBridge).
 */
export const WIND = 12.5;
export const INNER_END = 3.3;
export const OUTER_END = 15.8;

/** Where an arm is continued past its data, outward (lower β) or inward (higher β). */
interface Extension {
  /** Continue to this azimuth, or until this radius. */
  toBeta?: number;
  toRadius?: number;
  /** The pitch to continue at, degrees; else the fit's at that end. */
  pitch?: number;
  /** Fade out over this many degrees at the far end. */
  taper: number;
}

/** An arm's measured stretch, split at its kink, and its continuations either side. */
function stretch(
  key: string,
  arm: ReidArm,
  outward: Extension | null,
  inward: Extension | null,
  { strength = 1, taperData = 0 }: { strength?: number; taperData?: number } = {},
): ArmPiece[] {
  const pieces: ArmPiece[] = [];
  const base = { arm: key, anchorBeta: arm.betaKink, anchorR: arm.rKink, taperFrom: 0, taperTo: 0 };
  if (outward) {
    const anchorR = armRadius(arm, arm.betaMin);
    const pitch = outward.pitch ?? arm.pitchBelow;
    const from =
      outward.toBeta ?? betaAtRadius(arm.betaMin, anchorR, pitch, outward.toRadius ?? anchorR);
    pieces.push({
      arm: key,
      from,
      to: arm.betaMin,
      anchorBeta: arm.betaMin,
      anchorR,
      pitch,
      strength: CONTINUED * strength,
      taperFrom: outward.taper,
      taperTo: 0,
    });
  }
  if (arm.betaMin < arm.betaKink) {
    pieces.push({
      ...base,
      from: arm.betaMin,
      to: Math.min(arm.betaKink, arm.betaMax),
      pitch: arm.pitchBelow,
      strength,
      taperFrom: outward ? 0 : taperData,
    });
  }
  if (arm.betaMax > arm.betaKink) {
    pieces.push({
      ...base,
      from: Math.max(arm.betaKink, arm.betaMin),
      to: arm.betaMax,
      pitch: arm.pitchAbove,
      strength,
      taperTo: inward ? 0 : taperData,
    });
  }
  if (inward) {
    const anchorR = armRadius(arm, arm.betaMax);
    const pitch = inward.pitch ?? arm.pitchAbove;
    const to =
      inward.toBeta ?? betaAtRadius(arm.betaMax, anchorR, pitch, inward.toRadius ?? anchorR);
    pieces.push({
      arm: key,
      from: arm.betaMax,
      to,
      anchorBeta: arm.betaMax,
      anchorR,
      pitch,
      strength: CONTINUED * strength,
      taperFrom: 0,
      taperTo: inward.taper,
    });
  }
  return pieces;
}

/**
 * Norma and Outer joined into one arm, as usual: a log spiral from Norma's outer end
 * (β = 5°) around the far side to the Outer arm's inner end (β = 71°, a turn later), at the
 * pitch that joins them (about 9.6°).
 */
function normaOuterBridge(): ArmPiece {
  const norma = REID_ARMS.norma;
  const outer = REID_ARMS.outer;
  const fromR = armRadius(norma, norma.betaMin);
  const toBeta = outer.betaMax - 360;
  const toR = armRadius(outer, outer.betaMax);
  const pitch = Math.atan(Math.log(toR / fromR) / ((norma.betaMin - toBeta) * RAD)) / RAD;
  return {
    arm: "norma",
    from: toBeta,
    to: norma.betaMin,
    anchorBeta: norma.betaMin,
    anchorR: fromR,
    pitch,
    strength: CONTINUED,
    taperFrom: 0,
    taperTo: 0,
  };
}

/** The far 3-kpc arm: the near one turned half a turn, as Dame & Thaddeus (2008) found it. */
function farThreeKpc(pieces: ArmPiece[]): ArmPiece[] {
  return pieces.map((p) => ({
    ...p,
    arm: "threeKpcFar",
    from: p.from + 180,
    to: p.to + 180,
    anchorBeta: p.anchorBeta + 180,
    strength: p.strength * 0.8,
  }));
}

/** Every stretch of arm the model draws. */
function allPieces(): ArmPiece[] {
  const A = REID_ARMS;
  const nearThree = stretch(
    "threeKpc",
    A.threeKpc,
    { toBeta: -25, taper: 25 },
    { toBeta: 55, taper: 25 },
    { strength: 0.75 },
  );
  // Out to the disk's edge, and in to the bar, at WIND. Norma's and Scutum–Centaurus's fits
  // already wind in at about that pitch or steeper, so they keep their own.
  const out = { toRadius: OUTER_END, pitch: WIND, taper: 30 };
  const into = { toRadius: INNER_END, pitch: WIND, taper: 20 };
  return [
    ...nearThree,
    ...farThreeKpc(nearThree),
    ...stretch("norma", A.norma, null, { toRadius: INNER_END, taper: 15 }),
    normaOuterBridge(),
    ...stretch("outer", A.outer, out, null),
    ...stretch("scutumCentaurus", A.scutumCentaurus, out, { toRadius: INNER_END, taper: 15 }),
    ...stretch("sagittariusCarina", A.sagittariusCarina, out, into),
    // An isolated stretch (Reid et al.), so only a little past its data.
    ...stretch("local", A.local, { toBeta: -32, taper: 24 }, { toBeta: 58, taper: 24 }),
    ...stretch("perseus", A.perseus, out, into),
  ];
}

/** Every stretch of arm the model draws, computed once. */
export const ARM_PIECES: ArmPiece[] = allPieces();

/** Where each arm's name goes on the map: a point on its measured stretch, kpc. */
export const ARM_LABELS: { name: string; at: Vec3 }[] = (
  [
    ["perseus", 75],
    ["sagittariusCarina", 62],
    ["scutumCentaurus", 92],
    ["norma", 12],
    ["local", 22],
    ["outer", 38],
  ] as const
).map(([key, beta]) => {
  const arm = REID_ARMS[key];
  return { name: arm.name, at: planePoint(armRadius(arm, beta), beta) };
});

/** The most arm pieces the shader takes. */
export const MAX_PIECES = 32;

/**
 * The pieces packed for the face-on shader (shaders.ts): per piece, (from, to, anchor β,
 * anchor R) in radians and kpc; (tan ψ, cos ψ, strength, 0); (taper from, taper to, 0, 0)
 * in radians.
 */
export function pieceUniforms(pieces: ArmPiece[] = ARM_PIECES) {
  if (pieces.length > MAX_PIECES) throw new Error("Too many arm pieces for the shader");
  const a = new Float32Array(MAX_PIECES * 4);
  const b = new Float32Array(MAX_PIECES * 4);
  const c = new Float32Array(MAX_PIECES * 4);
  pieces.forEach((p, i) => {
    a.set([p.from * RAD, p.to * RAD, p.anchorBeta * RAD, p.anchorR], i * 4);
    b.set([Math.tan(p.pitch * RAD), Math.cos(p.pitch * RAD), p.strength, 0], i * 4);
    c.set([p.taperFrom * RAD, p.taperTo * RAD, 0, 0], i * 4);
  });
  return { a, b, c, count: pieces.length };
}
