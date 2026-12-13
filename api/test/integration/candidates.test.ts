// Gaia DR4's exoplanet candidates: totals against SQL, paging, one candidate with its
// solutions and host, the renumbered DR3 candidates, the object route and the records.
import { afterAll, expect, it } from 'vitest'
import {
  CandidateResponseSchema, CandidateSearchResponseSchema, ObjectCandidatesResponseSchema,
} from '../../src/v1/candidates-schemas.ts'
import { CatalogRowResponseSchema } from '../../src/v1/catalogs-schemas.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent
const LIST = 'gaia_dr4_candidates.gaia_exoplanet_candidates'
const total = async (path: string): Promise<number> => {
  const { status, body } = await api(path)
  expect(status, JSON.stringify(body?.error)).toBe(200)
  return body.metadata.page.total
}

afterAll(closeDatabase)

describeWithDatabase('GET /exoplanets/candidates', () => {
  it('matches its schema', async () => {
    const { status, body } = await api('/api/v1/exoplanets/candidates?limit=20')
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(CandidateSearchResponseSchema, body)
    expect(body.data).toHaveLength(20)
    expect(body.metadata.catalogs.map((c: any) => c.id)).toContain('gaia-dr4-exoplanet-candidates')
  })

  it('counts what SQL counts, by method and confirmation', async () => {
    const db = database()
    const [counts] = await db<{ all: number; transit: number; confirmed: number }[]>`
      select count(*)::int as all,
             count(*) filter (where gaia_candidate_id like 'Gaia-TROI-%')::int as transit,
             count(*) filter (where gaia_confirmed_id is not null)::int as confirmed
      from ${db(LIST)}`
    expect(await total('/api/v1/exoplanets/candidates?limit=1')).toBe(counts.all)
    expect(await total('/api/v1/exoplanets/candidates?method=transit&limit=1')).toBe(counts.transit)
    expect(await total('/api/v1/exoplanets/candidates?confirmed=only&limit=1')).toBe(counts.confirmed)
    expect(await total('/api/v1/exoplanets/candidates?confirmed=exclude&limit=1')).toBe(counts.all - counts.confirmed)
  })

  it('leaves out what ESA flags, and only that', async () => {
    const db = database()
    const [{ flagged }] = await db<{ flagged: number }[]>`
      select count(*)::int as flagged from ${db(LIST)} c
      where exists (select from unnest(string_to_array(coalesce(c.comments, ''), ';')) w(word)
                    where w.word !~ '^Gaia-(ASOI|TROI|RVOI)-[0-9]+$' and btrim(w.word) <> '')`
    expect(flagged).toBeGreaterThan(0)
    const all = await total('/api/v1/exoplanets/candidates?limit=1')
    expect(await total('/api/v1/exoplanets/candidates?flagged=exclude&limit=1')).toBe(all - flagged)
  })

  it('keeps hosts within distance_max, by gaia_source\'s parallax or else the solution\'s', async () => {
    const db = database()
    const [{ near }] = await db<{ near: number }[]>`
      select count(*)::int as near from ${db(LIST)} c
      join gaia_dr4_candidates.hosts h on h.candidate_source_id = c.source_id
      where h.parallax >= 1000.0 / 30`
    const { items } = await allPages(`/api/v1/exoplanets/candidates?distance_max=${enc('30 pc')}&sort=distance&limit=200`)
    // Every candidate with gaia_source's parallax in range, and some only a solution places.
    expect(items.filter((c: any) => c.parallax.source.catalog === 'gaia-dr4')).toHaveLength(near)
    expect(items.some((c: any) => c.parallax.source.catalog === 'gaia-dr4-exoplanet-candidates')).toBe(true)
    for (const c of items) expect(c.parallax.value).toBeGreaterThanOrEqual(1000 / 30)
    const parallaxes = items.map((c: any) => c.parallax.value)
    expect(parallaxes).toEqual([...parallaxes].sort((a, b) => b - a))
  })

  it('pages through a method\'s candidates once each', async () => {
    const { items, pages } = await allPages('/api/v1/exoplanets/candidates?method=radial_velocity&limit=7')
    const ids = items.map((c: any) => c.id)
    const [{ n }] = await database()<{ n: number }[]>`
      select count(*)::int as n from ${database()(LIST)} where gaia_candidate_id like 'Gaia-RVOI-%'`
    expect(pages).toBeGreaterThan(1)
    expect(ids).toHaveLength(n)
    expect(new Set(ids).size).toBe(n)
    expect(ids).toEqual([...ids].sort())
  })

  it('refuses a cursor from another search', async () => {
    const { body } = await api('/api/v1/exoplanets/candidates?limit=1')
    const { status } = await api(`/api/v1/exoplanets/candidates?limit=1&method=transit&cursor=${body.metadata.page.next_cursor}`)
    expect(status).toBe(400)
  })
})

describeWithDatabase('GET /exoplanets/candidates/{id}', () => {
  it('gives a confirmed candidate with its orbit, masses and host', async () => {
    const { status, body } = await api('/api/v1/exoplanets/candidates/Gaia-ASOI-00047')
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(CandidateResponseSchema, body)
    const c = body.data
    expect(c.method).toBe('astrometry')
    expect(c.confirmed_as).toBe('Gaia-4')
    expect(c.host).not.toBeNull()
    expect(c.gaia_source.designation).toMatch(/^Gaia DR4 \d+$/)
    const orbit = c.solutions.find((s: any) => s.solution_type === 'Orbital')
    expect(orbit.measurements.map((m: any) => m.quantity)).toContain('orbital_period')
    expect(orbit.source.record).toBe(`nss_two_body_orbit:${c.gaia_source.designation.slice(9)}`)
    const mass = c.masses.flatMap((m: any) => m.measurements).find((m: any) => m.quantity === 'mass')
    expect(mass.unit).toBe('M_sun')
  })

  it('reads ids loosely', async () => {
    const { status, body } = await api('/api/v1/exoplanets/candidates/gaia-asoi-47')
    expect(status).toBe(200)
    expect(body.data.id).toBe('Gaia-ASOI-00047')
  })

  it('finds the DR4 source of a DR3 candidate DR4 renumbered', async () => {
    // ESA's list gives WASP-11's DR3 id, 123376685084303360; DR4 numbered the star anew.
    const { status, body } = await api('/api/v1/exoplanets/candidates/Gaia-TROI-00063')
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.known_system).toBe('WASP-11')
    expect(body.data.gaia_source.designation).toBe('Gaia DR4 123376685087107968')
    expect(body.data.gaia_source.dr3_designation).toBe('Gaia DR3 123376685084303360')
    expect(body.data.gaia_source.dr3_matched_by).toBe('dr3_neighbourhood')
    expect(body.data.host).not.toBeNull()
  })

  it('gives a host ESA links to no DR3 source the DR3 source of its number, where the positions agree', async () => {
    // Gaia-ASOI-01310's host has an orbital solution, and no dr3_source_id: Stein 2051 B.
    const db = database()
    const [host] = await db<{ source_id: string; dr3_source_id: string | null }[]>`
      select h.source_id::text, h.dr3_source_id::text from ${db(LIST)} c
      join gaia_dr4_candidates.hosts h on h.candidate_source_id = c.source_id
      where c.gaia_candidate_id = 'Gaia-ASOI-01310'`
    expect(host.dr3_source_id).toBeNull()
    const { status, body } = await api('/api/v1/exoplanets/candidates/Gaia-ASOI-01310')
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expect(body.data.gaia_source).toMatchObject({
      designation: `Gaia DR4 ${host.source_id}`,
      dr3_designation: `Gaia DR3 ${host.source_id}`,
      dr3_matched_by: 'same_source_id_and_position',
    })
    expect(body.data.host.canonical_name).toBe('Stein 2051 B')
    const { body: listed } = await api(`/api/v1/objects/${body.data.host.id}/exoplanet-candidates`)
    expect(listed.data.map((c: any) => c.id)).toContain('Gaia-ASOI-01310')
  })

  it('links the hosts whose same-number DR3 source the ingest found, and only those', async () => {
    const db = database()
    const [{ found, given }] = await db<{ found: number; given: number }[]>`
      select count(*) filter (where same_number_dr3_ra is not null)::int as found,
             count(*) filter (where same_number_dr3_renumbered_to is not null)::int as given
      from gaia_dr4_candidates.hosts where dr3_source_id is null`
    // On 2026-12-13, 629 of the 643 hosts without one, all within 20 mas once moved.
    expect(found).toBeGreaterThan(600)
    expect(given).toBe(0)
    const sample = await db<{ id: string; found: boolean }[]>`
      (select c.gaia_candidate_id as id, true as found from ${db(LIST)} c
       join gaia_dr4_candidates.hosts h on h.candidate_source_id = c.source_id
       where h.dr3_source_id is null and h.same_number_dr3_ra is not null
       order by c.gaia_candidate_id limit 5)
      union all
      (select c.gaia_candidate_id, false from ${db(LIST)} c
       join gaia_dr4_candidates.hosts h on h.candidate_source_id = c.source_id
       where h.dr3_source_id is null and h.same_number_dr3_ra is null
       order by c.gaia_candidate_id limit 3)`
    for (const { id, found } of sample) {
      const { body } = await api(`/api/v1/exoplanets/candidates/${id}`)
      expect(body.data.gaia_source.dr3_matched_by, id).toBe(found ? 'same_source_id_and_position' : null)
    }
  })

  it('is a 404 for an id no candidate has', async () => {
    expect((await api('/api/v1/exoplanets/candidates/Gaia-ASOI-99999')).status).toBe(404)
    expect((await api('/api/v1/exoplanets/candidates/Kepler-22')).status).toBe(404)
  })
})

describeWithDatabase('GET /objects/{identifier}/exoplanet-candidates', () => {
  it('lists the candidates a host has, by the object\'s own Gaia ids', async () => {
    const one = await api('/api/v1/exoplanets/candidates/Gaia-TROI-00063')
    const host = one.body.data.host
    const { status, body } = await api(`/api/v1/objects/${host.id}/exoplanet-candidates`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ObjectCandidatesResponseSchema, body)
    expect(body.data.map((c: any) => c.id)).toContain('Gaia-TROI-00063')
    for (const c of body.data) expect(c.host.id).toBe(host.id)
  })

  it('is empty for an object with none', async () => {
    const { status, body } = await api('/api/v1/objects/Sun/exoplanet-candidates')
    expect(status).toBe(200)
    expect(body.data).toEqual([])
  })
})

describeWithDatabase('GET /catalogs/gaia-dr4-exoplanet-candidates/records/{key}', () => {
  it('gives a candidate\'s row and a source\'s solutions', async () => {
    const one = await api('/api/v1/catalogs/gaia-dr4-exoplanet-candidates/records/Gaia-ASOI-00047')
    expect(one.status, JSON.stringify(one.body?.error)).toBe(200)
    expectSchema(CatalogRowResponseSchema, one.body)
    const { body: candidate } = await api('/api/v1/exoplanets/candidates/Gaia-ASOI-00047')
    const record = candidate.data.solutions[0].source.record
    const { status, body } = await api(`/api/v1/catalogs/gaia-dr4-exoplanet-candidates/records/${enc(record)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(CatalogRowResponseSchema, body)
    expect(body.data.source.record).toBe(record)
    expect(body.data.rows.length).toBeGreaterThan(0)
  })
})
