import { NOMINAL_SOLAR_TEMPERATURE, unit } from '@arcosmos/astronomy'
import { describe, expect, it } from 'vitest'
import {
  derivedValues, distanceFromSun, distanceSettled, estimatedDiameter, MISCOPIED_ERRORS, radiusDiameter,
  radiusDistance, radiusFromAngularDiameter, radiusFromLuminosity, radiusParallax,
} from '../../src/v1/derived.ts'
import type { Measurement } from '../../src/v1/schemas.ts'

/** Half an au in nominal solar radii: an angle in mas over a parallax in mas, as a radius. */
const HALF_AU_IN_R_SUN = unit('AU').to(unit('R_sun')) / 2

const jmdc = { catalog: 'jmdc', release: '2026-11-19', record: 'HD29139' }

function m(quantity: string, value: number, error: number | null, catalog = 'jmdc', more: Partial<Measurement> = {}): Measurement {
  return {
    quantity, value, unit: 'mas',
    uncertainty: error === null ? null : { kind: 'symmetric', value: error },
    source: catalog === 'jmdc' ? jmdc : { catalog, release: '2026-10-14', record: '1' },
    ...more,
  }
}

/** One JMDC row's measurements: its limb-darkened and uniform-disk diameters, sharing one error. */
function row(ld: number | null, ud: number | null, error: number | null): Measurement[] {
  return [
    ...(ld === null ? [] : [m('angular_diameter_limb_darkened', ld, error)]),
    ...(ud === null ? [] : [m('angular_diameter_uniform_disk', ud, error)]),
  ]
}

/** One JSDC row's measurements: its estimated limb-darkened diameter and the fit's chi-square. */
function estimate(ld: number, error: number | null, chi2: number): Measurement[] {
  return [
    m('angular_diameter_limb_darkened_estimated', ld, error, 'jsdc'),
    { ...m('angular_diameter_estimate_chi2', chi2, null, 'jsdc'), unit: null },
  ]
}

function ref(bibcode: string) {
  return { bibcode, url: `https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(bibcode)}` }
}

/** A value from the literature compilation, in `unit` (mas by default), from Wittkowski et al. 2012. */
function lit(quantity: string, value: number, error: number | null, unit = 'mas', more: Partial<Measurement> = {}): Measurement {
  return {
    ...m(quantity, value, error, 'literature', { unit, reference: ref('2012A&A...540L..12W') }),
    source: { catalog: 'literature', release: '2026-12-01-700a20ae', record: 'V* VY CMa' },
    ...more,
  }
}

const SIMBAD_PLX = m('parallax', 48.94, 0.77, 'simbad')

describe('radius from angular diameter and parallax', () => {
  it('computes R = theta / parallax * au / (2 R_sun), with first-order errors', () => {
    const rows = [row(21.099, 19.626, 0.211), [SIMBAD_PLX]]
    const r = radiusFromAngularDiameter(rows)!
    const value = (21.099 / 48.94) * HALF_AU_IN_R_SUN
    expect(r.value).toBeCloseTo(value, 12)
    expect(r.value).toBeCloseTo(46.35, 2)
    expect(r.unit).toBe('R_sun')
    expect(r.method).toBe('angular_diameter_and_parallax')
    expect(r.uncertainty?.kind).toBe('symmetric')
    expect(r.uncertainty!.value).toBeCloseTo(value * Math.hypot(0.211 / 21.099, 0.77 / 48.94), 12)
    expect(r.inputs).toEqual([rows[0][0], SIMBAD_PLX])
    expect(HALF_AU_IN_R_SUN).toBeCloseTo(107.516, 3)
  })

  it('takes the most precise limb-darkened diameter, the first of equals', () => {
    const precise = row(20.21, 19.6, 0.29) // 1.43%
    const first = row(21.099, 19.626, 0.211) // 1.00%
    const equal = row(42.198, 39.252, 0.422) // 1.00%, later
    expect(radiusDiameter([precise, first, equal])).toBe(first[0])
  })

  it('skips diameters a paper adopted, and rows JMDC lists under the wrong star', () => {
    const from = (record: string, bibcode: string, ld: number, error: number) => [
      m('angular_diameter_limb_darkened', ld, error, 'jmdc', { reference: ref(bibcode), source: { ...jmdc, record } }),
    ]
    const algol = from('HD19356', '2014ApJ...797..119M', 1.35, 0.1)
    expect(radiusDiameter([algol])).toBeNull()
    const nuCet = from('HD16161', '2017A&A...601A...3W', 5.89, 0.05)
    expect(radiusDiameter([nuCet])).toBeNull()
    expect(radiusDiameter([from('HD4727', '2011PASP..123..964Z', 1.121, 0.009)])).toBeNull()
    // kappa Aqr's is 56 Gem's; 56 Gem's own still counts.
    expect(radiusDiameter([from('HD214376', '1981AJ.....86.1404B', 5.9, 1)])).toBeNull()
    const gem = from('HD57423', '1981AJ.....86.1404B', 5.9, 1)
    expect(radiusDiameter([gem])).toBe(gem[0])
    // The same paper's own target, and another measurement of the same star, still count.
    const rScl = from('HD8879', '2017A&A...601A...3W', 8.79, 0.15)
    expect(radiusDiameter([rScl])).toBe(rScl[0])
    const other = from('HD16161', '2003AJ....126.2502M', 1.2, 0.1)
    expect(radiusDiameter([nuCet, other])).toBe(other[0])
  })

  it('skips the widths their own paper doubts, for those stars alone', () => {
    const from = (record: string, ld: number) => [m('angular_diameter_limb_darkened', ld, 0.4, 'jmdc',
      { reference: ref('1989ApJ...340.1103H'), source: { ...jmdc, record } })]
    const betaSge = from('HD185958', 4.4)
    expect(radiusDiameter([betaSge])).toBeNull()
    expect(radiusFromAngularDiameter([betaSge, estimate(2.12, 0.15, 0.02), [SIMBAD_PLX]])!.method)
      .toBe('estimated_angular_diameter_and_parallax')
    expect(radiusDiameter([from('HD158899', 4.6)])).toBeNull()
    const other = from('HD140573', 5)
    expect(radiusDiameter([other])).toBe(other[0])
  })

  it('skips the paper whose errors JMDC miscopied, but not its values in the compilation', () => {
    const paper = { reference: ref(MISCOPIED_ERRORS) }
    // Canopus: 6.92(11) mas in the paper, 6.92 ± 0.0011 in JMDC, which would beat any other.
    const canopus = [m('angular_diameter_limb_darkened', 6.92, 0.0011, 'jmdc', paper)]
    expect(radiusDiameter([canopus])).toBeNull()
    const other = row(6.6, null, 0.7)
    expect(radiusDiameter([canopus, other])).toBe(other[0])
    // Without another, JSDC's estimate stands in.
    expect(radiusFromAngularDiameter([canopus, estimate(6.9, 0.6, 0.1), [SIMBAD_PLX]])!.method)
      .toBe('estimated_angular_diameter_and_parallax')
    // Copied from the paper itself, with its error, it counts.
    const copied = [lit('angular_diameter_limb_darkened', 6.92, 0.11, 'mas', paper)]
    expect(radiusDiameter([canopus, copied])).toBe(copied[0])
  })

  it('skips diameters without an error, and limb-darkened values outside 1 to 1.2 times their uniform disk', () => {
    expect(radiusDiameter([row(12.21, 19.689, 0.196)])).toBeNull() // smaller than the uniform disk
    expect(radiusDiameter([row(1.029, 3.857, 0.006)])).toBeNull() // a ratio in the diameter column
    expect(radiusDiameter([row(19.9, 13.0, 0.2)])).toBeNull() // 1.53 times
    expect(radiusDiameter([row(20, 18, null)])).toBeNull()
    expect(radiusDiameter([row(20, 18, 0)])).toBeNull()
    expect(radiusDiameter([row(null, 18, 0.2)])).toBeNull()
    // A row with no uniform disk can't be checked against one, and counts.
    const alone = row(43.15, null, 0.5)
    expect(radiusDiameter([alone])).toBe(alone[0])
    // The bounds hold whatever the order: a rejected row's more precise value doesn't win.
    const good = row(21.099, 19.626, 0.211)
    expect(radiusDiameter([row(12.21, 19.689, 0.05), good])).toBe(good[0])
  })

  it('skips a value its authors revised later, as JMDC\'s note says', () => {
    const noted = (note: string) => row(6.12, 5.85, 0.1).map((x) => ({ ...x, note }))
    const later = row(5.993, 5.823, 0.108)
    expect(radiusDiameter([noted('In 1974MNRAS.167..121H with markedly (2.5 sigma) different values'), later]))
      .toBe(later[0])
    expect(radiusDiameter([noted('See values Updated in 1974MNRAS.167..121H')])).toBeNull()
    // Other notes citing a publication don't count.
    const cited = noted('Limb-Darkening correction from 1999AJ....118.3032N')
    expect(radiusDiameter([cited, later])).toBe(cited[0])
  })

  it('checks a limb-darkened diameter against its own row only', () => {
    const rows = [row(20, null, 0.2), row(null, 30, 0.2)]
    expect(radiusDiameter(rows)).toBe(rows[0][0])
  })

  it('prefers SIMBAD\'s parallax, else the most precise, and needs parallax >= 5 sigma', () => {
    const cns5 = m('parallax', 49.0, 0.1, 'cns5')
    const gcns = m('parallax', 49.1, 0.05, 'gcns')
    expect(radiusParallax([cns5, SIMBAD_PLX, gcns])).toBe(SIMBAD_PLX)
    expect(radiusParallax([cns5, gcns])).toBe(gcns)

    const poorSimbad = m('parallax', 1.65, 0.45, 'simbad') // 3.7 sigma
    expect(radiusParallax([poorSimbad])).toBeNull()
    expect(radiusParallax([poorSimbad, cns5])).toBe(cns5)
    expect(radiusParallax([m('parallax', 5, 1, 'simbad')])).not.toBeNull() // exactly 5 sigma
    expect(radiusParallax([m('parallax', -2, 0.1, 'simbad'), m('parallax', 10, null, 'cns5')])).toBeNull()
    expect(radiusParallax([m('parallax', 10, 0.1, 'simbad', { limit: 'upper' })])).toBeNull()
    expect(radiusParallax([m('parallax', 10, 0.1, 'simbad', { unit: 'arcsec' })])).toBeNull()
  })

  it('falls back on an estimated diameter (JSDC), under its own method, only without a measured one', () => {
    const uySct = estimate(5.779068, 0.533145, 0.0186820)
    const gaia = m('parallax', 0.5166, 0.0494, 'simbad')
    const r = radiusFromAngularDiameter([uySct, [gaia]])!
    expect(r.method).toBe('estimated_angular_diameter_and_parallax')
    expect(r.value).toBeCloseTo((5.779068 / 0.5166) * HALF_AU_IN_R_SUN, 9)
    expect(r.value).toBeCloseTo(1202.75, 1)
    expect(r.uncertainty!.value / r.value).toBeCloseTo(Math.hypot(0.533145 / 5.779068, 0.0494 / 0.5166), 12)
    expect(r.inputs).toEqual([uySct[0], gaia])

    // A measured diameter wins, even a less precise one.
    const measured = row(21.099, 19.626, 2.1) // 10%
    const both = radiusFromAngularDiameter([estimate(20, 0.2, 0.1), measured, [SIMBAD_PLX]])!
    expect(both.method).toBe('angular_diameter_and_parallax')
    expect(both.inputs[0]).toBe(measured[0])
    // But a measured row that fails its checks leaves the estimate to stand in.
    expect(radiusFromAngularDiameter([estimate(20, 0.2, 0.1), row(1.029, 3.857, 0.006), [SIMBAD_PLX]])!.method)
      .toBe('estimated_angular_diameter_and_parallax')
  })

  it('gives no radius from an estimated diameter for a star with a published one', () => {
    const guess = estimate(20, 0.2, 0.1)
    const published = (more: Partial<Measurement> = {}, error: number | null = 0.2) =>
      m('radius', 2.73, error, 'nasa-exoplanet-archive', { unit: 'R_sun', ...more })
    // From a catalog or the compilation, with or without an error.
    for (const radius of [published(), published({}, null), lit('radius', 2.73, 0.2, 'R_sun')]) {
      expect(radiusFromAngularDiameter([guess, [SIMBAD_PLX], [radius]])).toBeNull()
      // The distance is still SIMBAD's.
      const [distance, ...others] = derivedValues([guess, [SIMBAD_PLX], [radius]])
      expect(others).toEqual([])
      expect(distance).toMatchObject({ quantity: 'distance', method: 'parallax', inputs: [SIMBAD_PLX] })
    }
    // A limit, a planet's radius or a model's estimate isn't a star's published radius.
    for (const radius of [
      published({ limit: 'upper' }), published({ unit: 'R_earth' }), published({ quantity: 'radius_estimated' }),
    ]) {
      expect(radiusFromAngularDiameter([guess, [SIMBAD_PLX], [radius]])!.method)
        .toBe('estimated_angular_diameter_and_parallax')
    }
    // A measured diameter still gives one.
    expect(radiusFromAngularDiameter([guess, row(21.099, 19.626, 0.211), [SIMBAD_PLX], [published()]])!.method)
      .toBe('angular_diameter_and_parallax')
  })

  it('skips an estimate whose chi-square is above 5, as JSDC flags them', () => {
    expect(estimatedDiameter([estimate(3, 0.1, 5.01)])).toBeNull()
    const atLimit = estimate(3, 0.1, 5)
    expect(estimatedDiameter([atLimit])).toBe(atLimit[0])
    const noChi2 = [estimate(3, 0.1, 0)[0]]
    expect(estimatedDiameter([noChi2])).toBe(noChi2[0])
    expect(estimatedDiameter([estimate(3, null, 0.1)])).toBeNull()
    expect(radiusFromAngularDiameter([estimate(3, 0.1, 9), [SIMBAD_PLX]])).toBeNull()
  })

  it('takes the literature compilation\'s diameter and parallax before any other', () => {
    // mu Cep: JMDC's 800 nm diameter is more precise, but molecular layers inflate it.
    const jmdcRow = row(20.584, 18.672, 0.48)
    const curated = [lit('angular_diameter_limb_darkened', 14.11, 0.6)]
    expect(radiusDiameter([jmdcRow, curated])).toBe(curated[0])
    const vlbi = lit('parallax', 0.83, 0.08, 'mas')
    expect(radiusDistance([SIMBAD_PLX, vlbi])).toBe(vlbi)
    expect(radiusParallax([SIMBAD_PLX, vlbi])).toBe(SIMBAD_PLX) // the catalogs' rule alone
    // A curated parallax under 5 sigma doesn't count.
    expect(radiusDistance([SIMBAD_PLX, lit('parallax', 0.83, 0.2, 'mas')])).toBe(SIMBAD_PLX)
  })

  it('takes the compilation\'s first usable diameter, as its curators order them, not the most precise', () => {
    // Alnilam: VERITAS's 0.660 ± 0.018 mas, then PIONIER's 0.667 ± 0.035.
    const veritas = [lit('angular_diameter_limb_darkened', 0.66, 0.018)]
    const pionier = [lit('angular_diameter_limb_darkened', 0.667, 0.035)]
    expect(radiusDiameter([veritas, pionier])).toBe(veritas[0])
    expect(radiusDiameter([pionier, veritas])).toBe(pionier[0])
    // One without an error isn't usable, and the next is taken.
    const bare = [lit('angular_diameter_limb_darkened', 0.7, null)]
    expect(radiusDiameter([bare, pionier, veritas])).toBe(pionier[0])
    // The catalogs' own are still ranked by precision, after the compilation's.
    const precise = row(0.65, 0.63, 0.005)
    expect(radiusDiameter([precise, pionier])).toBe(pionier[0])
    expect(radiusDiameter([row(0.65, 0.63, 0.02), precise])).toBe(precise[0])
  })

  it('takes the compilation\'s first usable distance, parallax or not, as its curators order them', () => {
    // VY CMa: the paper's average of two maser parallaxes, listed before them.
    const choi = lit('parallax', 0.88, 0.08, 'mas') // 9.1%
    const zhang = lit('parallax', 0.83, 0.08, 'mas') // 9.6%
    const mean = lit('distance', 1.17, null, 'kpc', { uncertainty: { kind: 'asymmetric', plus: 0.08, minus: -0.07 } }) // 6.8%
    expect(radiusDistance([mean, choi, zhang])).toBe(mean)
    // Listed first, the less precise is still taken: the order is the curators' decision.
    expect(radiusDistance([choi, zhang, mean])).toBe(choi)
    expect(radiusDistance([zhang, choi])).toBe(zhang)
    // Unusable ones are passed over: a parallax under 5 sigma, a distance without an error.
    expect(radiusDistance([lit('parallax', 0.83, 0.2, 'mas'), lit('distance', 1.17, null, 'kpc'), zhang])).toBe(zhang)
  })

  it('places a diameter at the compilation\'s distance when no parallax is usable', () => {
    const diameter = lit('angular_diameter_limb_darkened', 11.3, 0.3)
    const distance = lit('distance', 1.17, null, 'kpc', { uncertainty: { kind: 'asymmetric', plus: 0.08, minus: -0.07 } })
    const poorPlx = m('parallax', 0.4192, 0.4079, 'simbad')
    const r = radiusFromAngularDiameter([[diameter], [distance], [poorPlx]])!
    expect(r.method).toBe('angular_diameter_and_distance')
    const value = 11.3 * 1.17 * HALF_AU_IN_R_SUN
    expect(r.value).toBeCloseTo(value, 9)
    expect(r.value).toBeCloseTo(1421.5, 1) // the paper's 1420 ± 120
    // An asymmetric error counts as its larger side.
    expect(r.uncertainty!.value).toBeCloseTo(value * Math.hypot(0.3 / 11.3, 0.08 / 1.17), 9)
    expect(r.inputs).toEqual([diameter, distance])

    // In pc too; the first curated distance wins, a parallax or not; an estimate gets its own method.
    const pc = lit('distance', 1170, 80, 'pc')
    const plx = lit('parallax', 0.855, 0.03, 'mas')
    expect(radiusFromAngularDiameter([[diameter], [pc]])!.value).toBeCloseTo(value, 9)
    expect(radiusFromAngularDiameter([[diameter], [pc], [plx]])!.method).toBe('angular_diameter_and_distance')
    expect(radiusFromAngularDiameter([[diameter], [plx], [pc]])!.method).toBe('angular_diameter_and_parallax')
    // A curated distance comes before the catalogs' parallax.
    expect(radiusFromAngularDiameter([[diameter], [pc], [SIMBAD_PLX]])!.method)
      .toBe('angular_diameter_and_distance')
    expect(radiusFromAngularDiameter([estimate(14.302, 1.0, 0.06), [pc]])!.method)
      .toBe('estimated_angular_diameter_and_distance')
  })

  it('takes a distance only from the compilation, and only with an error', () => {
    const diameter = lit('angular_diameter_limb_darkened', 11.3, 0.3)
    expect(radiusDistance([m('distance', 1.2, 0.1, 'gcns', { unit: 'kpc' })])).toBeNull()
    expect(radiusDistance([lit('distance', 1.2, null, 'kpc')])).toBeNull()
    expect(radiusDistance([lit('distance', 1.2, 0.1, 'ly')])).toBeNull()
    expect(radiusFromAngularDiameter([[diameter], [lit('distance', 1.2, null, 'kpc')]])).toBeNull()
  })

  it('gives nothing without both a diameter and a parallax', () => {
    expect(radiusFromAngularDiameter([row(21.099, 19.626, 0.211)])).toBeNull()
    expect(radiusFromAngularDiameter([[SIMBAD_PLX]])).toBeNull()
    expect(derivedValues([[SIMBAD_PLX], [m('radius', 45.1, 0.1, 'nasa-exoplanet-archive', { unit: 'R_sun' })]])
      .map((d) => d.quantity)).toEqual(['distance'])
  })
})

describe('radius from luminosity and temperature', () => {
  const FOK = '2012ApJ...760...65F'
  const LATER = '2020AJ....160..145H'

  it('applies the Stefan-Boltzmann law to a pair one paper gives, against the nominal Sun', () => {
    const l = lit('luminosity', 440_000, null, 'L_sun', { reference: ref(FOK) })
    const t = lit('effective_temperature', 3200, null, 'K', { reference: ref(FOK) })
    const r = radiusFromLuminosity([l, t])!
    expect(r.method).toBe('luminosity_and_temperature')
    expect(r.value).toBeCloseTo(Math.sqrt(440_000) * (NOMINAL_SOLAR_TEMPERATURE / 3200) ** 2, 9)
    expect(r.value).toBeCloseTo(2158, 0)
    expect(r.uncertainty).toBeNull() // no errors published
    expect(r.inputs).toEqual([l, t])
    expect(radiusFromLuminosity([
      lit('luminosity', 1, null, 'L_sun', { reference: ref(FOK) }),
      lit('effective_temperature', NOMINAL_SOLAR_TEMPERATURE, null, 'K', { reference: ref(FOK) }),
    ])!.value).toBe(1)
  })

  const pair = (bibcode: string, logL: number, eLogL: number | null, t: number, eT: number | null) => [
    lit('log_luminosity', logL, eLogL, 'log10(L_sun)', { reference: ref(bibcode) }),
    lit('effective_temperature', t, eT, 'K', { reference: ref(bibcode) }),
  ]

  it('propagates errors and reads a log luminosity', () => {
    const tight = pair(LATER, 5.51, 0.05, 3200, 100)
    const r = radiusFromLuminosity(tight)!
    expect(r.inputs).toEqual(tight)
    const L = 10 ** 5.51
    const value = Math.sqrt(L) * (NOMINAL_SOLAR_TEMPERATURE / 3200) ** 2
    expect(r.value).toBeCloseTo(value, 6)
    // The log luminosity's error converts end by end, and the larger side counts: 10^0.05 - 1
    // of L (12.2%), wider than first order's ln 10 × 0.05 (11.5%).
    expect(r.uncertainty!.value).toBeCloseTo(value * Math.hypot((10 ** 0.05 - 1) / 2, 2 * 100 / 3200), 6)
  })

  it('takes the first pair the compilation lists, as its curators order them, not the most precise', () => {
    const loose = pair(FOK, 5.64, 0.2, 3200, 300)
    const tight = pair(LATER, 5.51, 0.05, 3200, 100)
    expect(radiusFromLuminosity([...loose, ...tight])!.inputs).toEqual(loose)
    expect(radiusFromLuminosity([...tight, ...loose])!.inputs).toEqual(tight)
    // Stephenson 2-18: Fok et al.'s pair, without errors, before a preprint's with one.
    const fok = pair(FOK, 5.64, null, 3200, null)
    const preprint = [
      lit('luminosity', 321_000, 115_000, 'L_sun', { reference: ref('2026arXiv260931362S') }),
      lit('effective_temperature', 3200, null, 'K', { reference: ref('2026arXiv260931362S') }),
    ]
    expect(radiusFromLuminosity([...fok, ...preprint])!.inputs).toEqual(fok)
    expect(radiusFromLuminosity([...preprint, ...fok])!.inputs).toEqual(preprint)
  })

  it('passes over a luminosity whose paper gives no temperature, and places a pair by its luminosity', () => {
    const alone = lit('luminosity', 630_000, null, 'L_sun', { reference: ref(LATER) })
    const fok = pair(FOK, 5.64, null, 3200, null)
    expect(radiusFromLuminosity([alone, ...fok])!.inputs).toEqual(fok)
    // A paper's temperature listed before another's luminosity doesn't move its pair ahead.
    const [laterL, laterT] = pair(LATER, 5.51, 0.05, 3200, 100)
    expect(radiusFromLuminosity([laterT, fok[0], fok[1], laterL])!.inputs).toEqual(fok)
  })

  it('pairs only values from one paper in the compilation', () => {
    expect(radiusFromLuminosity([
      lit('luminosity', 440_000, null, 'L_sun', { reference: ref(FOK) }),
      lit('effective_temperature', 3200, null, 'K', { reference: ref(LATER) }),
    ])).toBeNull()
    expect(radiusFromLuminosity([
      m('log_luminosity', 5.6, 0.1, 'nasa-exoplanet-archive', { unit: 'log10(L_sun)', reference: ref(FOK) }),
      m('effective_temperature', 3200, 100, 'nasa-exoplanet-archive', { unit: 'K', reference: ref(FOK) }),
    ])).toBeNull()
  })

  it('comes after any radius from an angular diameter', () => {
    const l = lit('luminosity', 270_000, 40_000, 'L_sun', { reference: ref(FOK) })
    const t = lit('effective_temperature', 3490, 90, 'K', { reference: ref(FOK) })
    expect(derivedValues([[l], [t]])[0].method).toBe('luminosity_and_temperature')
    const both = derivedValues([[l], [t], [lit('angular_diameter_limb_darkened', 11.3, 0.3)],
                                [lit('distance', 1.17, 0.08, 'kpc')]])
    expect(both.map((d) => d.method)).toEqual(['angular_diameter_and_distance', 'published_distance'])
  })
})

describe('distance from the Sun', () => {
  // Betelgeuse's parallaxes: Hipparcos's and SIMBAD's (the same 2007 value), and the
  // compilation's two, MacLeod et al. 2025's first.
  const HIP = m('parallax', 6.55, 0.83, 'hipparcos')
  const SIMBAD = m('parallax', 6.55, 0.83, 'simbad')
  const MACLEOD = lit('parallax', 5.8, 0.4)
  const HARPER = lit('parallax', 4.51, 0.8)
  const GAIA_DR4 = m('parallax', 7.1, 0.05, 'gaia-dr4')

  it('is the distance the radius was computed at, so the two agree', () => {
    const rows = [row(21.099, 19.626, 0.211), [SIMBAD_PLX], [m('parallax', 49.2, 0.3, 'hipparcos')]]
    const [radius, distance] = derivedValues(rows)
    expect(radius.inputs[1]).toBe(SIMBAD_PLX)
    expect(distance).toEqual({
      quantity: 'distance', value: 1000 / 48.94, unit: 'pc',
      uncertainty: { kind: 'symmetric', value: expect.closeTo(1000 / 48.94 * 0.77 / 48.94, 12) },
      method: 'parallax', inputs: [SIMBAD_PLX],
    })
    // Gaia DR4's, read apart, doesn't move it, however precise.
    expect(derivedValues(rows, [GAIA_DR4])[1].inputs).toEqual([SIMBAD_PLX])
  })

  it('takes the literature compilation\'s first usable parallax before SIMBAD\'s or Hipparcos\'s', () => {
    const d = distanceFromSun([HIP, SIMBAD, MACLEOD, HARPER], null)!
    expect(d.inputs).toEqual([MACLEOD])
    expect(d.value).toBeCloseTo(1000 / 5.8, 12)
    expect(d.uncertainty!.value).toBeCloseTo(1000 / 5.8 * 0.4 / 5.8, 12)
  })

  it('takes SIMBAD\'s usable parallax, else the most precise, Gaia DR4\'s included', () => {
    expect(distanceFromSun([HIP, SIMBAD], null)!.inputs).toEqual([SIMBAD])
    expect(distanceFromSun([HIP, SIMBAD, GAIA_DR4], null)!.inputs).toEqual([SIMBAD])
    expect(distanceFromSun([HIP, GAIA_DR4], null)!.inputs).toEqual([GAIA_DR4])
    // SIMBAD's under 5 sigma gives way.
    const poor = m('parallax', 1.2, 0.5, 'simbad')
    expect(distanceFromSun([poor, HIP], null)!.inputs).toEqual([HIP])
  })

  it('places a star by a luminosity and temperature\'s radius at the distance a radius would use', () => {
    const FOK = '2012ApJ...760...65F'
    const l = lit('luminosity', 440_000, null, 'L_sun', { reference: ref(FOK) })
    const t = lit('effective_temperature', 3200, null, 'K', { reference: ref(FOK) })
    const [radius, distance] = derivedValues([[l, t], [HIP]])
    expect(radius.method).toBe('luminosity_and_temperature')
    expect(distance.inputs).toEqual([HIP])
  })

  it('falls back on a published distance, converted to parsecs, an asymmetric error by its larger side', () => {
    const ly = m('distance', 6000, null, 'simbad', {
      unit: 'ly', uncertainty: { kind: 'asymmetric', plus: 900, minus: -600 },
    })
    const d = distanceFromSun([m('parallax', 0.2, 0.3, 'simbad'), ly], null)!
    expect(d.method).toBe('published_distance')
    expect(d.unit).toBe('pc')
    expect(d.value).toBeCloseTo(6000 * unit('ly').to(unit('pc')), 9)
    expect(d.uncertainty!.value).toBeCloseTo(900 * unit('ly').to(unit('pc')), 9)
    expect(d.inputs).toEqual([ly])
    // Without an error, it has none.
    expect(distanceFromSun([m('distance', 4.05, null, 'literature', { unit: 'kpc' })], null)!.uncertainty).toBeNull()
  })

  it('gives none from a limit, a parallax under 5 sigma, or a distance in another unit', () => {
    expect(distanceFromSun([m('parallax', 1.2, 0.5, 'hipparcos')], null)).toBeNull()
    expect(distanceFromSun([m('distance', 120, 10, 'simbad', { unit: 'pc', limit: 'lower' })], null)).toBeNull()
    expect(distanceFromSun([m('distance', 0.5, 0.1, 'simbad', { unit: 'Mpc' })], null)).toBeNull()
    expect(distanceFromSun([], null)).toBeNull()
  })

  it('is settled, so Gaia DR4 needn\'t be read, when a radius, the compilation or SIMBAD gives it', () => {
    const settled = (rows: Measurement[][]) => distanceSettled(derivedValues(rows))
    expect(settled([row(21.099, 19.626, 0.211), [HIP]])).toBe(true)
    expect(settled([[HIP, MACLEOD]])).toBe(true)
    expect(settled([[HIP, SIMBAD]])).toBe(true)
    expect(settled([[lit('distance', 4.05, 0.2, 'kpc')]])).toBe(true)
    // Gaia DR4's might be more precise than Hipparcos's, or give one where none is usable.
    expect(settled([[HIP]])).toBe(false)
    expect(settled([[m('distance', 4.05, null, 'literature', { unit: 'kpc' })]])).toBe(false)
    expect(settled([])).toBe(false)
  })
})
