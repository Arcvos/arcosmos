// Gaia DR4 (GAIA_DR4.md): computed ids and designations, the request's lookup of DR4 rows
// and of the DR4 source a DR3 one probably is, and DR4's measurements, against a tiny build
// of real rows (fixtures/gaia-dr4-build.ts).
import { describe, expect, it } from 'vitest'
import {
  gaiaDesignationId, gaiaDr4DesignationId, gaiaDr4Measurements, gaiaDr4ObjectId, gaiaDr4SourceOfObjectId, gaiaDr4Type,
  gaiaObjectId, gaiaSourceOfObjectId, isGaiaObjectId, sameSourceByPosition,
} from '../../src/v1/gaia-objects.ts'
import { DR4_CLASS_COLUMNS, gaiaLookup } from '../../src/v1/gaia-sources.ts'
import {
  DR4_ONLY, PROXIMA_DR4, PROXIMA_SOURCE, RENUMBERED_DR3, RENUMBERED_DR4, SAME_NUMBER, UNNAMED_DR4, UNNAMED_SOURCE,
  fixtureBucket,
} from '../gaia-fixture.ts'

describe('a Gaia DR4 id and designation', () => {
  it('is a version-8 UUID with its own release marker, giving the source id back', () => {
    for (const sourceId of [0n, PROXIMA_DR4, DR4_ONLY, 2n ** 63n - 1n]) {
      const id = gaiaDr4ObjectId(sourceId)
      expect(id).toMatch(/^67616961-0004-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(gaiaDr4SourceOfObjectId(id)).toBe(sourceId)
      expect(isGaiaObjectId(id)).toBe(true)
    }
  })

  it('never stands for the same number in DR3, nor the other way', () => {
    // DR4 numbered its sources afresh: the same number can name another star.
    expect(gaiaDr4ObjectId(PROXIMA_DR4)).not.toBe(gaiaObjectId(PROXIMA_DR4))
    expect(gaiaSourceOfObjectId(gaiaDr4ObjectId(PROXIMA_DR4))).toBeNull()
    expect(gaiaDr4SourceOfObjectId(gaiaObjectId(PROXIMA_DR4))).toBeNull()
    expect(gaiaDr4DesignationId(`Gaia DR4 ${DR4_ONLY}`)).toBe(DR4_ONLY)
    expect(gaiaDr4DesignationId(`  gaia dr4   ${DR4_ONLY} `)).toBe(DR4_ONLY)
    expect(gaiaDr4DesignationId(`Gaia DR3 ${DR4_ONLY}`)).toBeNull()
    expect(gaiaDesignationId(`Gaia DR4 ${DR4_ONLY}`)).toBeNull()
    expect(isGaiaObjectId('5f8e1019-8e42-4940-ab91-f22a66261b5f')).toBe(false)
  })
})

describe('the request\'s Gaia DR4 lookup', () => {
  const bucket = () => fixtureBucket({ dr4: true })

  it('reads a source\'s core and companion columns as one row', async () => {
    const row = await gaiaLookup(bucket()).dr4(PROXIMA_DR4)
    expect(row).toMatchObject({ source_id: String(PROXIMA_DR4), dr3_source_id: String(PROXIMA_SOURCE), ref_epoch: 2017.5 })
    // Columns of both builds, so the companion was read at the core's location.
    for (const column of ['parallax', 'tentative_parallax_bias', 'astrometry_origin', 'classprob_dsc_combmod_star']) {
      expect(row).toHaveProperty(column)
    }
    expect(await gaiaLookup(bucket()).dr4(PROXIMA_DR4 + 1n)).toBeNull()
  })

  it('knows a source\'s DR3 counterpart from its ids\' row group alone', async () => {
    expect(await gaiaLookup(bucket()).dr4Link(UNNAMED_DR4)).toEqual({ dr3: UNNAMED_SOURCE })
    expect(await gaiaLookup(bucket()).dr4Link(DR4_ONLY)).toEqual({ dr3: null })
    expect(await gaiaLookup(bucket()).dr4Link(DR4_ONLY + 1n)).toBeNull()
  })

  it('finds the DR4 source a DR3 one is: the same number, else through the links', async () => {
    expect(await gaiaLookup(bucket()).dr4Of(PROXIMA_SOURCE)).toEqual({ source: PROXIMA_DR4, by: 'dr3_neighbourhood' })
    expect(await gaiaLookup(bucket()).dr4Of(RENUMBERED_DR3)).toEqual({ source: RENUMBERED_DR4, by: 'dr3_neighbourhood' })
    expect(RENUMBERED_DR4).not.toBe(RENUMBERED_DR3)
    // A number DR4 holds for another star, or not at all, isn't taken for the DR3 source.
    expect(await gaiaLookup(bucket()).dr4Of(DR4_ONLY)).toBeNull()
    expect(await gaiaLookup(bucket()).dr4Of(PROXIMA_SOURCE + 1n)).toBeNull()
  })

  it('finds the DR3 source a DR4 one is: ESA\'s counterpart, and none where DR3 has no source of its number', async () => {
    expect(await gaiaLookup(bucket()).dr3Of(UNNAMED_DR4)).toEqual({ source: UNNAMED_SOURCE, by: 'dr3_neighbourhood' })
    expect(await gaiaLookup(bucket()).dr3Of(RENUMBERED_DR4)).toEqual({ source: RENUMBERED_DR3, by: 'dr3_neighbourhood' })
    // DR4_ONLY has no counterpart, and the DR3 fixture no source of its number.
    expect(await gaiaLookup(bucket()).dr3Of(DR4_ONLY)).toBeNull()
    expect(await gaiaLookup(bucket()).sameNumberDr3(DR4_ONLY)).toBeNull()
    expect(await gaiaLookup(bucket()).dr3Of(DR4_ONLY + 1n)).toBeNull()
    // A source ESA links isn't looked for by its number.
    expect(await gaiaLookup(bucket()).sameNumberDr3(PROXIMA_DR4)).toBeNull()
  })

  it('takes the DR3 source of a DR4 source\'s number for it where ESA gives none and the positions agree', async () => {
    // Stein 2051 B: no dr3_source_id in DR4, and the DR3 source of its number 2.3 mas away once moved.
    expect((await gaiaLookup(bucket()).dr4(SAME_NUMBER))?.dr3_source_id).toBeNull()
    const same = { source: SAME_NUMBER, by: 'same_source_id_and_position' }
    expect(await gaiaLookup(bucket()).dr3Of(SAME_NUMBER)).toEqual(same)
    expect(await gaiaLookup(bucket()).dr4Of(SAME_NUMBER)).toEqual(same)
    // With its row read first, the position comes from the row.
    const lookup = gaiaLookup(bucket())
    await lookup.dr4(SAME_NUMBER)
    expect(await lookup.sameNumberDr3(SAME_NUMBER)).toBe(SAME_NUMBER)
    // Without a DR4 build there is nothing to compare.
    expect(await gaiaLookup(fixtureBucket()).dr4Of(SAME_NUMBER)).toBeNull()
  })

  it('reads a source\'s class columns alone, or from its row once read', async () => {
    const alone = await gaiaLookup(bucket()).dr4Class(PROXIMA_DR4)
    expect(Object.keys(alone!).sort()).toEqual([...DR4_CLASS_COLUMNS].sort())
    const lookup = gaiaLookup(bucket())
    const row = (await lookup.dr4(PROXIMA_DR4))!
    expect(alone).toEqual(Object.fromEntries(DR4_CLASS_COLUMNS.map((c) => [c, row[c]])))
    expect(await lookup.dr4Class(PROXIMA_DR4)).toEqual(alone)
    expect(await gaiaLookup(bucket()).dr4Class(DR4_ONLY + 1n)).toBeNull()
  })

  it('finds nothing where no DR4 build is published', async () => {
    const dr3Only = gaiaLookup(fixtureBucket())
    expect(await dr3Only.dr4(PROXIMA_DR4)).toBeNull()
    expect(await dr3Only.dr4Of(PROXIMA_SOURCE)).toBeNull()
    expect(await dr3Only.exists(PROXIMA_SOURCE)).toBe(true)
  })
})

describe('a Gaia DR4 source with no DR3 counterpart of its own', () => {
  // Stein 2051 B's DR4 source, which has an orbital solution and so no dr3_source_id, and the
  // DR3 source of the same number, as builds v1 and v2 hold them. It moves 2.4" a year.
  const dr4 = { ra: 67.81497157876402, dec: 58.968669170324176, phot_g_mean_mag: 12.355213 }
  const dr3 = {
    ra: 67.81389197465391, dec: 58.969481205135885, pmra: 1334.7796929514584, pmdec: -1947.638150541708,
    parallax: 181.2730074917688, phot_g_mean_mag: 12.336190223693848,
  }

  it('is the DR3 source of its number when that source, moved to DR4\'s epoch, lies on it', () => {
    expect(sameSourceByPosition(dr4, dr3)).toBe(true)
    // Unmoved, the two are 3.5" apart.
    expect(sameSourceByPosition(dr4, { ...dr3, pmra: null, pmdec: null })).toBe(false)
  })

  it('is not, past 1" or 1 mag, or without a position', () => {
    expect(sameSourceByPosition({ ...dr4, dec: dr4.dec + 0.9 / 3600 }, dr3)).toBe(true)
    expect(sameSourceByPosition({ ...dr4, dec: dr4.dec + 1.1 / 3600 }, dr3)).toBe(false)
    expect(sameSourceByPosition({ ...dr4, phot_g_mean_mag: 14.5 }, dr3)).toBe(false)
    // A G missing on either side doesn't count against it.
    expect(sameSourceByPosition({ ...dr4, phot_g_mean_mag: null }, dr3)).toBe(true)
    expect(sameSourceByPosition({ ...dr4, ra: null }, dr3)).toBe(false)
    expect(sameSourceByPosition(dr4, { ...dr3, dec: null })).toBe(false)
  })
})

describe('a Gaia DR4 source\'s type', () => {
  const row = (star: number | null, quasar: number | null, galaxy: number | null, inQso = false, inGalaxy = false) => ({
    classprob_dsc_combmod_star: star, classprob_dsc_combmod_quasar: quasar, classprob_dsc_combmod_galaxy: galaxy,
    in_qso_candidates: inQso, in_galaxy_candidates: inGalaxy,
  })

  it('is a star when DSC-Combmod says so with a probability above one half', () => {
    expect(gaiaDr4Type(row(0.97, 0.02, 0.01))).toBe('star')
    expect(gaiaDr4Type(row(0.5, 0.5, 0))).toBeNull()
  })

  it('is a galaxy, quasars included, only when ESA\'s candidate table agrees', () => {
    expect(gaiaDr4Type(row(0.1, 0.8, 0.1, true))).toBe('galaxy')
    expect(gaiaDr4Type(row(0.1, 0.8, 0.1))).toBeNull()
    expect(gaiaDr4Type(row(0.2, 0.1, 0.7, false, true))).toBe('galaxy')
    expect(gaiaDr4Type(row(0.2, 0.1, 0.7, true, false))).toBeNull()
  })

  it('is unknown without probabilities', async () => {
    expect(gaiaDr4Type(row(null, null, null))).toBeNull()
    expect(gaiaDr4Type(null)).toBeNull()
    // Real rows: Proxima Centauri is a star; this source has no BP/RP classification.
    const lookup = gaiaLookup(fixtureBucket({ dr4: true }))
    expect(gaiaDr4Type(await lookup.dr4Class(PROXIMA_DR4))).toBe('star')
    expect(gaiaDr4Type(await lookup.dr4Class(DR4_ONLY))).toBeNull()
  })
})

describe('a Gaia DR4 source\'s measurements', () => {
  const source = { catalog: 'gaia-dr4', release: 'dr4-v1', record: '1' }

  it('carry ESA\'s warnings with the values they concern', async () => {
    const row = (await gaiaLookup(fixtureBucket({ dr4: true })).dr4(PROXIMA_DR4))!
    const measured = gaiaDr4Measurements(row, source)
    const parallax = measured.find((m) => m.quantity === 'parallax')!
    expect(parallax).toMatchObject({ value: row.parallax, basis: row.astrometry_origin, source })
    expect(parallax.note).toMatch(/parallax_zero_point/)
    expect(measured.find((m) => m.quantity === 'parallax_zero_point')).toMatchObject({
      value: row.tentative_parallax_bias, unit: 'mas',
    })
  })

  it('never put a model estimate under a measured quantity', async () => {
    for (const sourceId of [PROXIMA_DR4, UNNAMED_DR4, DR4_ONLY, RENUMBERED_DR4]) {
      const row = (await gaiaLookup(fixtureBucket({ dr4: true })).dr4(sourceId))!
      for (const m of gaiaDr4Measurements(row, source)) {
        const model = ['GSP-Phot', 'FLAME', 'ESP-UCD', 'ESP-ELS'].some((p) => m.basis?.startsWith(p))
          || m.basis === row.ap_origin || m.basis === row.extinction_origin
        if (model && !m.quantity.startsWith('magnitude_')) expect(m.quantity).toMatch(/_estimated$/)
        if (m.basis?.startsWith('GSP-Phot') || m.basis === 'FLAME') {
          expect(m.uncertainty?.kind).toBe('percentiles')
        }
      }
    }
  })

  it('give a value ESA preferred from another module once, without an uncertainty', () => {
    const row = { teff_gspphot: 5000, teff_gspphot_lower: 4900, teff_gspphot_upper: 5100, teff: 5200, ap_origin: 'ap_rvs' }
    const teff = gaiaDr4Measurements(row, source).filter((m) => m.quantity === 'effective_temperature_estimated')
    expect(teff).toEqual([
      expect.objectContaining({ value: 5000, basis: 'GSP-Phot', uncertainty: { kind: 'percentiles', p16: 4900, p84: 5100 } }),
      expect.objectContaining({ value: 5200, basis: 'ap_rvs', uncertainty: null }),
    ])
    const fromXp = gaiaDr4Measurements({ ...row, teff: 5000, ap_origin: 'ap_xp' }, source)
      .filter((m) => m.quantity === 'effective_temperature_estimated')
    expect(fromXp).toHaveLength(1)
    expect(fromXp[0].note).toMatch(/preferred/)
  })

  it('mark as preferred the module whose value is ESA\'s, not the table it names', async () => {
    // Proxima Centauri: ap_origin is ap_xp, but ESA's temperature is ESP-UCD's, and it
    // gives no preferred gravity or metallicity.
    const row = (await gaiaLookup(fixtureBucket({ dr4: true })).dr4(PROXIMA_DR4))!
    expect(row.ap_origin).toBe('ap_xp')
    expect(row.teff).toBe(row.teff_espucd)
    const measured = gaiaDr4Measurements(row, source)
    const preferred = measured.filter((m) => m.note?.includes('preferred'))
    expect(preferred.map((m) => [m.quantity, m.basis])).toEqual([
      ['extinction_gaia_g_estimated', 'GSP-Phot (MARCS library)'],
      ['reddening_gaia_bp_rp_estimated', 'GSP-Phot (MARCS library)'],
      ['effective_temperature_estimated', 'ESP-UCD'],
    ])
    // Nothing is added for ESA's value either: it is ESP-UCD's, or there is none.
    expect(measured.filter((m) => m.basis === 'ap_xp')).toEqual([])
  })
})
