// Gaia G and BP - RP estimated from Hipparcos photometry, for the stars too bright for
// Gaia. The relations are Gaia EDR3's own, fitted between the catalogues: Riello et al.
// 2021, A&A 649, A3, Table C.2 (coefficients and scatter) and Table C.1 (the color range
// each holds in), Tables 8 and 7 in the arXiv version. Past B-V = 1.4 the B-V relations hold
// for M giants only, not M dwarfs, which no star this bright is.
import { distanceModulus, q } from '@arcosmos/astronomy'

export const GAIA_RELATIONS_BIBCODE = '2021A&A...649A...3R'

/** The paper that measured how far Hipparcos's Hp of Sirius is off (HP_SATURATED_BELOW). */
export const PILEUP_BIBCODE = '2014AJ....147..127B'

interface Relation {
  /** Coefficients of the polynomial in the color, constant first. */
  coefficients: number[]
  /** The fit's scatter, one sigma, in magnitudes. */
  sigma: number
  /** The color range the fit holds in, both ends excluded. */
  range: [number, number]
}

/** G - Hp as a function of B-V. */
export const G_HP_FROM_B_V: Relation =
  { coefficients: [-0.02392, -0.4069, 0.04569, -0.0452], sigma: 0.02417, range: [-0.25, 1.9] }
/** G - Hp as a function of V-I. */
export const G_HP_FROM_V_I: Relation =
  { coefficients: [0.01546, -0.4308, -0.01872], sigma: 0.08191, range: [-0.25, 5.0] }
/** BP - RP as a function of V-I. */
export const BP_RP_FROM_V_I: Relation =
  { coefficients: [-0.01612, 1.274, -0.08143], sigma: 0.082, range: [-0.5, 3.5] }
/** G - V, from Johnson V, as a function of B-V. */
export const G_V_FROM_B_V: Relation =
  { coefficients: [-0.04749, -0.0124, -0.2901, 0.02008], sigma: 0.04772, range: [-0.4, 3.3] }

/**
 * Below this Hp, Hipparcos's own magnitude is too faint to use, and G comes from the star's V
 * instead. The pulse-counting electronics of Hipparcos's detector saturated on the brightest
 * stars (pulse pileup): Sirius's Hp is about 0.37 mag too faint, while for stars fainter than
 * V = 1 Hp and V agree within about 0.02 (Bohlin 2014, AJ 147, 127, Sect. IV.2).
 *
 * Checked against SIMBAD's V on 2026-12-28, as the G each gives here: from Hp, Sirius (Hp
 * -1.09) is 0.39 mag fainter than from V, and Canopus (Hp -0.55) 0.15. Of 16 stars from Vega
 * (Hp 0.09) to Dubhe (1.95), the two differ by -0.01 to 0.12: at most about twice the two
 * relations' scatter together (0.053), and Dubhe, far too faint to saturate, differs by 0.07.
 * So only those two take V, the other stars' Hp being the more precise.
 */
export const HP_SATURATED_BELOW = 0

const inRange = (r: Relation, x: number) => x > r.range[0] && x < r.range[1]
const value = (r: Relation, x: number) => r.coefficients.reduceRight((sum, c) => sum * x + c, 0)
const slope = (r: Relation, x: number) =>
  r.coefficients.slice(1).reduceRight((sum, c, i) => sum * x + c * (i + 1), 0)

export interface HipparcosPhotometry {
  hp: number
  hpError: number | null
  /** Null where the catalog has no color. */
  bV: number | null
  /** Null where the catalog gives no error for B-V. */
  bVError: number | null
  vI: number | null
  /** The star's distance from the Sun in parsecs, or null where it has none. */
  distance: number | null
  /** The distance's one sigma, or null where it has none. */
  distanceError: number | null
  /**
   * The star's Johnson V, with its error where one is published, for a star brighter than
   * HP_SATURATED_BELOW. Null or left out where none is known.
   */
  v?: { value: number; error: number | null } | null
}

export interface GaiaEstimate {
  /** `from`: G - Hp from B-V or from V-I, or G - V from B-V (`v`). */
  g: { value: number; sigma: number; from: 'b_v' | 'v_i' | 'v' }
  bpRp: { value: number; sigma: number } | null
  /** `distanceSigma` is the distance's share of its error. */
  absoluteG: { value: number; sigma: number | null; distanceSigma: number | null } | null
}

/**
 * The star's G, BP - RP and absolute G as Gaia would have measured them, or null without a
 * color a relation holds for.
 *
 * G is Hp plus G - Hp from B-V or from V-I, whichever is the more certain. From B-V, one
 * sigma is the fit's scatter and the color's error carried through the fit's slope, so it
 * needs a published error; from V-I, which has no error, it is the fit's scatter alone.
 * Hp's own error is added to either. BP - RP is from V-I, with the fit's scatter. The
 * absolute G is G less the distance modulus at the distance given.
 *
 * Where Hp is saturated (below HP_SATURATED_BELOW), G is V plus G - V from B-V instead, its
 * one sigma the fit's scatter, the color's error through its slope and V's error. Without a
 * V, or a B-V that relation can use, it is Hp's, saturated as it is.
 */
export function gaiaEstimate(p: HipparcosPhotometry): GaiaEstimate | null {
  const g = gFromV(p) ?? gFromHp(p)
  if (!g) return null

  const bpRp = p.vI !== null && inRange(BP_RP_FROM_V_I, p.vI)
    ? { value: value(BP_RP_FROM_V_I, p.vI), sigma: BP_RP_FROM_V_I.sigma }
    : null

  let absoluteG: GaiaEstimate['absoluteG'] = null
  if (p.distance !== null && p.distance > 0) {
    // G less the distance modulus, as @arcosmos/astronomy computes it: the distance's share of
    // the error is 5 / ln 10 × sigma / d to first order, which for 1 / parallax is
    // 5 / ln 10 × sigma / parallax.
    const modulus = distanceModulus(q(p.distance, 'pc', p.distanceError === null ? {} : { sigma: p.distanceError }))
    const absolute = q(g.value, 'mag', { sigma: g.sigma }).minus(modulus)
    absoluteG = { value: absolute.value, sigma: absolute.sigma, distanceSigma: modulus.sigma }
  }
  return { g, bpRp, absoluteG }
}

/** G from V, for a star whose Hp is saturated; null for any other, or where it can't be had. */
function gFromV(p: HipparcosPhotometry): GaiaEstimate['g'] | null {
  if (!(p.hp < HP_SATURATED_BELOW) || !p.v) return null
  if (p.bV === null || p.bVError === null || !(p.bVError > 0) || !inRange(G_V_FROM_B_V, p.bV)) return null
  return {
    value: p.v.value + value(G_V_FROM_B_V, p.bV),
    sigma: Math.hypot(G_V_FROM_B_V.sigma, slope(G_V_FROM_B_V, p.bV) * p.bVError, p.v.error ?? 0),
    from: 'v',
  }
}

/** G from Hp, by the more certain of its two colors, or null without a color either holds for. */
function gFromHp(p: HipparcosPhotometry): GaiaEstimate['g'] | null {
  const candidates: GaiaEstimate['g'][] = []
  if (p.bV !== null && p.bVError !== null && p.bVError > 0 && inRange(G_HP_FROM_B_V, p.bV)) {
    candidates.push({
      value: p.hp + value(G_HP_FROM_B_V, p.bV),
      sigma: Math.hypot(G_HP_FROM_B_V.sigma, slope(G_HP_FROM_B_V, p.bV) * p.bVError),
      from: 'b_v',
    })
  }
  if (p.vI !== null && inRange(G_HP_FROM_V_I, p.vI)) {
    candidates.push({ value: p.hp + value(G_HP_FROM_V_I, p.vI), sigma: G_HP_FROM_V_I.sigma, from: 'v_i' })
  }
  if (candidates.length === 0) return null
  const best = candidates.reduce((a, b) => (b.sigma < a.sigma ? b : a))
  return { ...best, sigma: Math.hypot(best.sigma, p.hpError ?? 0) }
}
