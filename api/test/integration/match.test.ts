// POST /sky/match against the loaded database: the same objects as the cone search at
// J2000, SIMBAD positions moved by their proper motion to another epoch, and a status for
// every position.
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

/** Where a SIMBAD position (J2000) is `years` later, moved as cross-match moves it. */
function movedBy(row: { ra: number; dec: number; pmra: number; pmdec: number }, years: number) {
  return {
    ra: row.ra + (row.pmra * years) / 3_600_000 / Math.cos((row.dec * Math.PI) / 180),
    dec: row.dec + (row.pmdec * years) / 3_600_000,
  }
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

  it('moves a fast star by its proper motion to the position\'s epoch', async () => {
    const sql = database()
    const [star] = await sql<{ oid: string; ra: number; dec: number; pmra: number; pmdec: number }[]>`
      select oid::text, ra, dec, pmra, pmdec from simbad.basic where main_id = 'NAME Barnard''s star'`
    const now = movedBy(star, 16)
    const body = await match({ positions: [{ ...now, epoch: 2016 }, now], radius: '2 arcsec' })

    const found = body.data[0].matches.find((m: any) => m.source.record === star.oid)
    expect(found.separation.value).toBeLessThan(0.001)
    expect(found.position).toMatchObject({ ra: star.ra, dec: star.dec, epoch: 2000 })
    expect(found.moved).toMatchObject({ epoch: 2016, proper_motion: { ra: star.pmra, dec: star.pmdec, unit: 'mas/yr' } })
    expect(found.moved.ra).toBeCloseTo(now.ra, 9)
    expect(found.moved.dec).toBeCloseTo(now.dec, 9)
    // At J2000 the star is where SIMBAD puts it, about 166" away, so it isn't within 2".
    const then = body.data[1]
    expect(then.status === 'unmatched' || !then.matches.some((m: any) => m.source.record === star.oid)).toBe(true)
  })

  it('finds a star just slower than the fast movers through the widened search', async () => {
    const sql = database()
    const [star] = await sql<{ oid: string; ra: number; dec: number; pmra: number; pmdec: number }[]>`
      select oid::text, ra, dec, pmra, pmdec from simbad.basic
      where pmra is not null and pmdec is not null and abs(dec) < 60
        and sqrt(pmra ^ 2 + pmdec ^ 2) between ${FAST_MOVER_MAS_YR * 0.8} and ${FAST_MOVER_MAS_YR * 0.99}
      order by oid limit 1`
    // 26 years at over 400 mas/yr is more than 10", far outside a 1" radius at J2000.
    const body = await match({ positions: [{ ...movedBy(star, 26), epoch: 2026 }], radius: '1 arcsec' })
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
