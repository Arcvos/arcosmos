// POST /sky/match against the loaded database: the same objects as the cone search at
// J2000, SIMBAD positions moved by their space motion to another epoch, and a status for
// every position.
import { moveStar, time } from '@arcosmos/astronomy'
import { afterAll, expect, it } from 'vitest'
import { SkyConeResponseSchema } from '../../src/v1/cone.ts'
import { FAST_MOVER_MAS_YR, MatchResponseSchema } from '../../src/v1/match.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, postJson } from '../helpers.ts'

afterAll(closeDatabase)

async function match(body: unknown) {
  const { status, body: answer } = await postJson('/api/v1/sky/match', body)
  expect(status).toBe(200)
  expectSchema(MatchResponseSchema, answer)
  return answer
}

interface SimbadStar { oid: string; ra: number; dec: number; pmra: number; pmdec: number; plx: number | null; rv: number | null; coo_err_maj?: number; pm_err_maj?: number }

/** Where a SIMBAD star (J2000) is at `epoch`, by the library's motion (Astropy's apply_space_motion). */
function movedTo(star: SimbadStar, epoch: number) {
  const at = moveStar(
    { raDeg: star.ra, decDeg: star.dec, pmRaCosdecMasYr: star.pmra, pmDecMasYr: star.pmdec, parallaxMas: star.plx, radialVelocityKmS: star.rv },
    time(2000, { format: 'jyear' }),
    time(epoch, { format: 'jyear' }),
  )
  return { ra: at.raDeg, dec: at.decDeg }
}

/** Where it is at `epoch` moved in a straight line on the sky, ignoring its parallax and radial velocity. */
function linearTo(star: SimbadStar, epoch: number) {
  const years = epoch - 2000
  return {
    ra: star.ra + (star.pmra * years) / 3_600_000 / Math.cos((star.dec * Math.PI) / 180),
    dec: star.dec + (star.pmdec * years) / 3_600_000,
  }
}

/** The angle in arcseconds between two positions, small-angle. */
function arcsec(a: { ra: number; dec: number }, b: { ra: number; dec: number }) {
  const cos = Math.cos((b.dec * Math.PI) / 180)
  return Math.hypot((a.ra - b.ra) * cos, a.dec - b.dec) * 3600
}

describeWithDatabase('POST /sky/match', () => {
  it('finds at J2000 what the cone search finds, in the same order, and counts them all', async () => {
    const sql = database()
    const [sirius] = await sql<{ ra: number; dec: number }[]>`select ra, dec from simbad.basic where main_id = '* alf CMa'`
    // Sirius alone, and the core of the globular cluster M 13, crowded with stars.
    const positions = [{ ra: sirius.ra, dec: sirius.dec }, { ra: 250.4234750, dec: 36.4613194 }]
    const body = await match({ positions, radius: '60 arcsec', limit: 50 })
    for (const [i, p] of positions.entries()) {
      const { body: cone } = await api(`/api/v1/sky/cone?ra=${p.ra}&dec=${p.dec}&radius=60 arcsec&limit=1000`)
      expectSchema(SkyConeResponseSchema, cone)
      const entry = body.data[i]
      expect(entry.status).toBe('matched')
      expect(entry.query).toEqual({ ...p, epoch: 2000 })
      expect(entry.total).toBe(cone.metadata.page.total)
      expect(entry.matches.map((m: any) => m.object.id)).toEqual(cone.data.slice(0, 50).map((m: any) => m.object.id))
      for (const [j, m] of entry.matches.entries()) {
        expect(m.separation.value).toBeCloseTo(cone.data[j].separation.value, 9)
        expect(m.moved).toBeNull()
      }
    }
    expect(body.data[1].total).toBeGreaterThan(50)
    expect(body.metadata.counts).toEqual({ matched: 2, unmatched: 0, invalid: 0 })
    expect(body.metadata.query).toEqual({ radius: { value: 60, unit: 'arcsec', deg: 60 / 3600 }, limit: 50 })
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('simbad')
  })

  it('moves a fast star by its space motion to the position\'s epoch', async () => {
    const sql = database()
    const [star] = await sql<SimbadStar[]>`
      select oid::text, ra, dec, pmra, pmdec, plx_value as plx, rvz_radvel as rv, coo_err_maj, pm_err_maj
      from simbad.basic where main_id = 'NAME Barnard''s star'`
    expect(star.plx).toBeGreaterThan(0)
    expect(star.rv).not.toBeNull()
    const in2016 = movedTo(star, 2016)
    // By 2100 Barnard's star, coming nearer, has moved several arcseconds further than its
    // proper motion alone would take it.
    const in2100 = movedTo(star, 2100)
    expect(arcsec(in2100, linearTo(star, 2100))).toBeGreaterThan(5)
    const body = await match({ positions: [{ ...in2016, epoch: 2016 }, { ...in2100, epoch: 2100 }, in2016], radius: '1 arcsec' })

    for (const [i, epoch, at] of [[0, 2016, in2016], [1, 2100, in2100]] as const) {
      const found = body.data[i].matches.find((m: any) => m.source.record === star.oid)
      expect(found.separation.value).toBeLessThan(0.001)
      expect(found.position).toMatchObject({ ra: star.ra, dec: star.dec, epoch: 2000 })
      expect(found.moved).toMatchObject({ epoch, proper_motion: { ra: star.pmra, dec: star.pmdec, unit: 'mas/yr' } })
      expect(found.moved.ra).toBeCloseTo(at.ra, 9)
      expect(found.moved.dec).toBeCloseTo(at.dec, 9)
      // The position's larger error and the proper motion's over the years moved, in quadrature.
      expect(found.moved.uncertainty).toEqual({ kind: 'symmetric', value: expect.any(Number), unit: 'mas' })
      expect(found.moved.uncertainty.value)
        .toBeCloseTo(Math.hypot(star.coo_err_maj!, star.pm_err_maj! * (epoch - 2000)), 6)
    }
    // At J2000 the star is where SIMBAD puts it, about 166" away, so it isn't within 1".
    const then = body.data[2]
    expect(then.status === 'unmatched' || !then.matches.some((m: any) => m.source.record === star.oid)).toBe(true)
  })

  it('finds a star just slower than the fast movers through the widened search', async () => {
    const sql = database()
    const [star] = await sql<SimbadStar[]>`
      select oid::text, ra, dec, pmra, pmdec, plx_value as plx, rvz_radvel as rv from simbad.basic
      where pmra is not null and pmdec is not null and abs(dec) < 60
        and sqrt(pmra ^ 2 + pmdec ^ 2) between ${FAST_MOVER_MAS_YR * 0.8} and ${FAST_MOVER_MAS_YR * 0.99}
      order by oid limit 1`
    // 26 years at over 400 mas/yr is more than 10", far outside a 1" radius at J2000.
    const body = await match({ positions: [{ ...movedTo(star, 2026), epoch: 2026 }], radius: '1 arcsec' })
    const found = body.data[0].matches.find((m: any) => m.source.record === star.oid)
    expect(found.separation.value).toBeLessThan(0.001)
  })

  it('gives each position its own status: invalid ones out of range, unmatched where nothing is near', async () => {
    const body = await match({
      positions: [
        { ra: 400, dec: 0 },
        { ra: 10, dec: 95 },
        { ra: 10, dec: 10, epoch: 1800 },
        // Nothing lies within a thousandth of an arcsecond of this.
        { ra: 123.456789, dec: -12.345678 },
      ],
      radius: '0.001 arcsec',
    })
    expect(body.data.map((d: any) => d.status)).toEqual(['invalid', 'invalid', 'invalid', 'unmatched'])
    expect(body.data[0].message).toMatch(/^ra must be/)
    expect(body.data[1].message).toMatch(/^dec must be/)
    expect(body.data[2].message).toMatch(/^epoch must be/)
    expect(body.data[2].query).toEqual({ ra: 10, dec: 10, epoch: 1800 })
    expect(body.metadata.counts).toEqual({ matched: 0, unmatched: 1, invalid: 3 })
  })
})
