// Planets, systems, SIMBAD's hierarchy, published solutions, classifications and types,
// against the loaded database. Counts are checked against SQL run here, not hardcoded.
import { afterAll, expect, it } from 'vitest'
import { ClassificationsResponseSchema, TypesResponseSchema } from '../../src/v1/classifications-schemas.ts'
import { HierarchyResponseSchema } from '../../src/v1/hierarchy.ts'
import { PlanetsResponseSchema } from '../../src/v1/schemas.ts'
import { SolutionsResponseSchema } from '../../src/v1/solutions.ts'
import { SystemResponseSchema } from '../../src/v1/system.ts'
import { allPages, api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

const enc = encodeURIComponent

afterAll(closeDatabase)
const idOf = async (name: string): Promise<string> => (await api(`/api/v1/objects/${enc(name)}`)).body.data.id

/** An object's SIMBAD oids, from its catalog records. */
async function simbadOids(objectId: string): Promise<string[]> {
  const rows = await database()<{ oid: string }[]>`
    select record_key as oid from object_catalog_records where object_id = ${objectId} and catalog_id = 'simbad'`
  return rows.map((r) => r.oid)
}

describeWithDatabase('planets and systems', () => {
  it('lists TRAPPIST-1\'s seven planets by orbital period', async () => {
    const { status, body } = await api('/api/v1/objects/TRAPPIST-1/planets')
    expect(status).toBe(200)
    expectSchema(PlanetsResponseSchema, body)
    expect(body.data.map((p: any) => p.canonical_name)).toEqual('bcdefgh'.split('').map((l) => `TRAPPIST-1 ${l}`))
    const periods = body.data.map((p: any) => p.measurements.find((m: any) => m.quantity === 'orbital_period').value)
    expect(periods).toEqual([...periods].sort((a, b) => a - b))
  })

  it('finds alpha Cen\'s system from the system or from one of its stars', async () => {
    const [system, a, b] = await Promise.all(['alf Cen', 'alf Cen A', 'alf Cen B'].map(idOf))
    const fromSystem = (await api('/api/v1/objects/alf%20Cen/system')).body
    expectSchema(SystemResponseSchema, fromSystem)
    expect(fromSystem.data.system.object.id).toBe(system)
    expect(fromSystem.data.stars.map((s: any) => s.object.id).sort()).toEqual([a, b].sort())
    expect(fromSystem.metadata.found_by).toBe('target')
    const fromStar = (await api('/api/v1/objects/alf%20Cen%20A/system')).body
    expect(fromStar.data.system.object.id).toBe(system)
    expect(fromStar.metadata.found_by).toBe('parent')
  })

  it('replaces a planet with its host star, and lists circumbinary planets with the system', async () => {
    const trappist = (await api('/api/v1/objects/TRAPPIST-1%20e/system')).body
    expect(trappist.metadata.found_by).toBe('host_star')
    expect(trappist.data.stars[0].planets).toHaveLength(7)
    const kepler16 = (await api('/api/v1/objects/Kepler-16%20b/system')).body
    expect(kepler16.data.system_planets.map((p: any) => p.id)).toContain(await idOf('Kepler-16 b'))
  })

  it('answers 422 for an object that is not a star system', async () => {
    const { status, body } = await api('/api/v1/objects/Pleiades/system')
    expect(status).toBe(422)
    expect(body.error.code).toBe('not_a_system')
  })
})

describeWithDatabase('SIMBAD hierarchy', () => {
  it('pages through all of the Pleiades\' links once each, matching SQL', async () => {
    const pleiades = await idOf('Pleiades')
    const { items, totals } = await allPages('/api/v1/objects/Pleiades/members?limit=1000')
    const keys = items.map((l: any) => `${l.object.id}|${l.reference?.bibcode ?? ''}|${l.membership}`)
    expect(new Set(keys).size, 'duplicate links').toBe(keys.length)
    expect(new Set(totals).size).toBe(1)
    const [{ n }] = await database()<{ n: number }[]>`
      select count(*)::int as n from (
        select distinct child, membership, link_bibcode from simbad.h_link
        where parent in ${database()((await simbadOids(pleiades)).map(BigInt))}) x`
    // Links whose member has no Arcosmos object are left out; identity sync gives every
    // SIMBAD object one, so none should be.
    expect(items.length).toBe(n)
    expect(totals[0]).toBe(n)
  })

  it('finds alpha Cen A\'s parent', async () => {
    const { body } = await api('/api/v1/objects/alf%20Cen%20A/parents')
    expectSchema(HierarchyResponseSchema, body)
    expect(body.data.map((l: any) => l.object.id)).toContain(await idOf('alf Cen'))
  })
})

describeWithDatabase('published solutions', () => {
  it('lists every parameter set the archive holds for a planet, default first', async () => {
    const { body } = await api('/api/v1/objects/Proxima%20Cen%20b/solutions')
    expectSchema(SolutionsResponseSchema, body)
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from nea.ps where pl_name = 'Proxima Cen b'`
    expect(body.data).toHaveLength(n)
    expect(body.data[0].default).toBe(true)
    // The per-paper rows have no published key, so no measurement claims one.
    for (const set of body.data) for (const m of set.measurements) expect(m.source.record).toBeUndefined()
  })

  it('lists every stellar parameter set for a host', async () => {
    const { body } = await api('/api/v1/objects/TRAPPIST-1/solutions')
    const [{ n }] = await database()<{ n: number }[]>`select count(*)::int as n from nea.stellarhosts where hostname = 'TRAPPIST-1'`
    expect(body.data.filter((s: any) => s.kind === 'star')).toHaveLength(n)
  })
})

describeWithDatabase('classifications and types', () => {
  it('lists each of an object\'s SIMBAD classifications once, matching SQL', async () => {
    const { body } = await api('/api/v1/objects/Proxima%20Centauri/classifications')
    expectSchema(ClassificationsResponseSchema, body)
    const oids = (await simbadOids(await idOf('Proxima Centauri'))).map(BigInt)
    const [{ n }] = await database()<{ n: number }[]>`
      select count(*)::int as n from (select distinct trim(otype), origin from simbad.otypes where oidref in ${database()(oids)}) x`
    expect(body.data).toHaveLength(n)
  })

  it('types a star whose SIMBAD main type is a candidate by its confirmed types', async () => {
    // Aldebaran is a candidate long-period variable (LP?), Stephenson 2-18 a candidate red
    // supergiant (s?r). SIMBAD also types each a star (*), so neither is unclassified.
    for (const name of ['Aldebaran', 'Stephenson 2-18']) {
      const object = (await api(`/api/v1/objects/${enc(name)}`)).body.data
      const { body } = await api(`/api/v1/objects/${object.id}/classifications`)
      const main = body.data.find((c: any) => c.main)
      expect(main.definition.candidate, name).toBe(true)
      const confirmedStar = body.data.some((c: any) => c.definition?.candidate === false && c.definition.canonical_type === 'star')
      expect(confirmedStar, name).toBe(true)
      expect(object.object_type, name).toBe('star')
      expect(body.metadata.current_types.canonical.type, name).toBe('star')
    }
  })

  it('doesn\'t type a planet candidate a star, though SIMBAD also types it one', async () => {
    // HD 169142 b: SIMBAD's main type is Pl?, and it also carries * (2026-12-01).
    const object = (await api(`/api/v1/objects/${enc('HD 169142 b')}`)).body.data
    const { body } = await api(`/api/v1/objects/${object.id}/classifications`)
    expect(body.data.find((c: any) => c.main)?.otype).toBe('Pl?')
    expect(body.data.some((c: any) => c.otype === '*')).toBe(true)
    expect(object.object_type).not.toBe('star')
  })

  it('lists every SIMBAD type with the canonical type SQL maps it to', async () => {
    const { body } = await api('/api/v1/types')
    expectSchema(TypesResponseSchema, body)
    const rows = await database()<{ otype: string; canonical: string | null }[]>`
      select otype, simbad_object_type(otype, path, is_candidate) as canonical from simbad.otypedef`
    expect(body.data.simbad_types).toHaveLength(rows.length)
    const byType = new Map(rows.map((r) => [r.otype.trim(), r.canonical]))
    for (const t of body.data.simbad_types) expect(t.canonical_type, t.otype).toBe(byType.get(t.otype))
  })
})
