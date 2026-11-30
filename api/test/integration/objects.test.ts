// Object lookup and resolution, against the loaded database.
import { afterAll, describe, expect, it } from 'vitest'
import { ResolveResponseSchema } from '../../src/v1/resolve.ts'
import { AmbiguousSchema, NotFoundSchema, ObjectResponseSchema } from '../../src/v1/schemas.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, postJson } from '../helpers.ts'

const enc = encodeURIComponent

afterAll(closeDatabase)

describeWithDatabase('GET /objects/{identifier}', () => {
  it.each([
    'Proxima Centauri', 'Proxima Cen b', 'M 31', 'Sirius', 'TRAPPIST-1 e', 'Betelgeuse', 'HD 209458 b',
    'Gaia DR3 5853498713190525696', "Barnard's Star", 'Sgr A*', 'Pleiades', 'Crab Nebula', '3C 273', 'CoRoT-10 b',
    'Kepler-16',
  ])('%s matches its schema exactly', async (name) => {
    const { status, body } = await api(`/api/v1/objects/${enc(name)}`)
    expect(status, JSON.stringify(body?.error)).toBe(200)
    expectSchema(ObjectResponseSchema, body)
  })

  it('keeps each catalog\'s parallax as its own measurement, with provenance', async () => {
    const { body } = await api('/api/v1/objects/Proxima%20Centauri')
    const parallaxes = body.data.measurements.filter((m: any) => m.quantity === 'parallax')
    expect(parallaxes.map((m: any) => m.source.catalog).sort()).toEqual(['cns5', 'gcns', 'hipparcos', 'simbad'])
    for (const m of parallaxes) {
      expect(m.unit).toBe('mas')
      expect(m.uncertainty?.kind).toBe('symmetric')
      expect(m.source.release).toBeTruthy()
      // Gaia's is 768.07; Hipparcos measured 771.64 +- 2.6.
      expect(m.value).toBeGreaterThan(768)
      expect(m.value).toBeLessThan(772)
    }
    const simbad = body.metadata.catalogs.find((c: any) => c.id === 'simbad')
    expect(simbad.license).toMatch(/ODbL/)
  })

  it('resolves spellings and designations of one object to the same id', async () => {
    const ids = await Promise.all(['M 31', 'M31', 'm31', 'NGC 224'].map(async (name) =>
      (await api(`/api/v1/objects/${enc(name)}`)).body.data.id))
    expect(new Set(ids).size).toBe(1)
  })

  it('looks an object up by id, the same as by name', async () => {
    const byName = (await api('/api/v1/objects/Vega')).body
    const byId = (await api(`/api/v1/objects/${byName.data.id}`)).body
    expect(byId.data.id).toBe(byName.data.id)
    expect(byId.metadata.resolution.method).toBe('object_id')
  })

  it('answers 300 with the candidates when a name fits several objects equally well', async () => {
    const { status, body } = await api('/api/v1/objects/1')
    expect(status).toBe(300)
    expectSchema(AmbiguousSchema, body)
    expect(body.error.details.candidates.length).toBeGreaterThan(1)
  })

  it.each(['%', 'V*', '*', 'nothing-xyz', '00000000-0000-0000-0000-000000000000'])(
    'answers 404 for %s (including queries that normalize to nothing)', async (query) => {
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      expect(status).toBe(404)
      expectSchema(NotFoundSchema, body)
    })

  it('decodes percent-encoded bibcodes from the archive\'s links', async () => {
    const { body } = await api('/api/v1/objects/CoRoT-10%20b')
    const bibcodes = body.data.measurements.flatMap((m: any) => (m.reference?.bibcode ? [m.reference.bibcode] : []))
    expect(bibcodes.length).toBeGreaterThan(0)
    for (const bibcode of bibcodes) expect(bibcode).not.toContain('%')
  })

  it('derives a star\'s radius from its best angular diameter and SIMBAD\'s parallax', async () => {
    const { body } = await api('/api/v1/objects/Aldebaran')
    const id = body.data.id
    // The rules, in SQL: the most precise limb-darkened diameter with an error, within 1 to
    // 1.2 times its row's uniform disk and not revised later, and SIMBAD's parallax at 5 sigma
    // or better.
    // Read as the API reads them: real columns as their text, not widened to float8.
    const [row] = await database()<Record<'ld' | 'e' | 'plx' | 'plx_err', number | string>[]>`
      with diameter as (
        select d."LDdiam" as ld, d."e_LDdiam" as e
        from object_catalog_records r
        join jmdc.diameters d on d."ID1" = r.record_key
        where r.object_id = ${id} and r.catalog_id = 'jmdc' and d."LDdiam" > 0 and d."e_LDdiam" > 0
          and (d."UDdiam" is null or d."LDdiam" between d."UDdiam" and 1.2 * d."UDdiam")
          and coalesce(d."Notes", '') !~* '(updated in|different values)'
        order by d."e_LDdiam" / d."LDdiam", r.record_key, d.source_row
        limit 1
      ), parallax as (
        select b.plx_value as plx, b.plx_err
        from object_catalog_records r
        join simbad.basic b on b.oid = case when r.catalog_id = 'simbad' then r.record_key::bigint end
        where r.object_id = ${id} and r.catalog_id = 'simbad' and b.plx_err > 0 and b.plx_value >= 5 * b.plx_err
        order by r.confidence desc, r.record_key
        limit 1
      )
      select * from diameter, parallax`
    if (!row) return // JMDC isn't loaded
    const expected = { ld: Number(row.ld), e: Number(row.e), plx: Number(row.plx), plx_err: Number(row.plx_err) }

    expectSchema(ObjectResponseSchema, body)
    const [radius, ...others] = body.data.derived
    expect(others).toEqual([])
    expect(radius.quantity).toBe('radius')
    expect(radius.method).toBe('angular_diameter_and_parallax')
    expect(radius.unit).toBe('R_sun')
    const value = (expected.ld / expected.plx) * 149_597_870.7 / (2 * 695_700)
    expect(radius.value).toBeCloseTo(value, 9)
    expect(radius.uncertainty.value).toBeCloseTo(value * Math.hypot(expected.e / expected.ld, expected.plx_err / expected.plx), 9)

    // The inputs are two of the object's own measurements, as listed.
    const [diameter, parallax] = radius.inputs
    expect(body.data.measurements).toContainEqual(diameter)
    expect(body.data.measurements).toContainEqual(parallax)
    expect(diameter).toMatchObject({ quantity: 'angular_diameter_limb_darkened', value: expected.ld, source: { catalog: 'jmdc' } })
    expect(parallax).toMatchObject({ quantity: 'parallax', value: expected.plx, source: { catalog: 'simbad' } })
  })

  it('derives nothing for an object without the inputs', async () => {
    for (const name of ['M 31', 'TRAPPIST-1 e']) {
      const { body } = await api(`/api/v1/objects/${enc(name)}`)
      expect(body.data.derived).toEqual([])
    }
  })
})

describeWithDatabase('POST /objects/resolve', () => {
  it('gives every identifier its own status, in the order sent', async () => {
    const identifiers = ['Proxima Centauri', '1', 'nothing-xyz', '  ', 'M 31', 'Proxima Centauri']
    const { status, body } = await postJson('/api/v1/objects/resolve', { identifiers })
    expect(status).toBe(200)
    expectSchema(ResolveResponseSchema, body)
    expect(body.data.map((d: any) => d.status)).toEqual(['resolved', 'ambiguous', 'not_found', 'invalid', 'resolved', 'resolved'])
    expect(body.data.map((d: any) => d.query)).toEqual(identifiers)
    expect(body.data[0].object.id).toBe(body.data[5].object.id)
    expect(body.metadata.counts).toEqual({ resolved: 3, ambiguous: 1, not_found: 1, invalid: 1 })
  })

  it('gives each resolved entry the position GET /objects gives, and cites its catalog', async () => {
    // An object SIMBAD places with an error ellipse, then stars, planets, a Gaia id and a galaxy.
    const [simbadPlaced] = await database()<{ id: string }[]>`
      select o.id from astronomical_objects o
      join object_catalog_records r on r.object_id = o.id and r.catalog_id = 'simbad'
      join simbad.basic b on b.oid = case when r.catalog_id = 'simbad' then r.record_key::bigint end
      where o.position_catalog_id = 'simbad' and o.merged_into is null and b.coo_err_maj is not null
      limit 1`
    const identifiers = [
      simbadPlaced.id, 'Proxima Centauri', 'TRAPPIST-1 e', 'Gaia DR3 5853498713190525696', 'M 31', 'HD 209458 b',
    ]
    const { status, body } = await postJson('/api/v1/objects/resolve', { identifiers })
    expect(status).toBe(200)
    expectSchema(ResolveResponseSchema, body)
    const cited = body.metadata.catalogs.map((c: any) => c.id)
    for (const entry of body.data) {
      expect(entry.status, entry.query).toBe('resolved')
      const { body: object } = await api(`/api/v1/objects/${entry.object.id}`)
      expect(entry.position, entry.query).toEqual(object.data.position)
      if (entry.position?.source) expect(cited, entry.query).toContain(entry.position.source.catalog)
    }
    expect(body.data[0].position.uncertainty?.kind).toBe('error_ellipse')
  })

  it('gives a null position to an object no hosted catalog places', async () => {
    const [row] = await database()<{ id: string }[]>`
      select id from astronomical_objects where ra_deg is null and merged_into is null limit 1`
    if (!row) return
    const { body } = await postJson('/api/v1/objects/resolve', { identifiers: [row.id] })
    expect(body.data[0].status).toBe('resolved')
    expect(body.data[0].position).toBeNull()
  })

  it('resolves 100 identifiers in one request', async () => {
    const names = ['Sirius', 'Vega', 'Betelgeuse', 'Polaris', 'TRAPPIST-1', 'HD 209458', '51 Peg', 'Ross 128', 'Tau Ceti', 'Altair']
    const identifiers = Array.from({ length: 100 }, (_, i) => names[i % names.length])
    const { status, body } = await postJson('/api/v1/objects/resolve', { identifiers })
    expect(status).toBe(200)
    expect(body.data).toHaveLength(100)
    expect(body.metadata.counts.resolved).toBe(100)
  })
})
