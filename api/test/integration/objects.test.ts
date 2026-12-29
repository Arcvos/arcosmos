// Object lookup and resolution, against the loaded database.
import { afterAll, describe, expect, it } from 'vitest'
import { MISCOPIED_ERRORS } from '../../src/v1/derived.ts'
import { ResolveResponseSchema } from '../../src/v1/resolve.ts'
import { AmbiguousSchema, ObjectResponseSchema, UnknownIdentifierSchema } from '../../src/v1/schemas.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, missing, NO_FLUX, postJson, skipWithoutFullData } from '../helpers.ts'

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

  // SIMBAD's magnitudes (simbad.flux) come with the first harvest that brings them; a
  // database harvested before has none, and the object reads without them.
  it('lists SIMBAD\'s magnitudes, every band SIMBAD holds, in band order, with references', async (ctx) => {
    const [{ loaded }] = await database()<{ loaded: boolean }[]>`select to_regclass('simbad.flux') is not null as loaded`
    if (!loaded) skipWithoutFullData(ctx, NO_FLUX)
    const rows = await database()<{ filter: string; flux: number; system: string | null; bibcode: string }[]>`
      select f.filter, f.flux, f.system, f.bibcode from simbad.flux f
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = f.oidref::text
      join astronomical_objects o on o.id = r.object_id
      where o.canonical_name = 'Proxima Centauri' and f.flux is not null`
    expect(rows.length).toBeGreaterThan(0)
    const { body } = await api('/api/v1/objects/Proxima%20Centauri')
    const magnitudes = body.data.measurements.filter((m: any) => /^magnitude_[a-z]$/.test(m.quantity))
    const bands = 'ubvrijhk'
    expect(magnitudes.map((m: any) => m.quantity))
      .toEqual(rows.map((r) => `magnitude_${r.filter.toLowerCase()}`).sort((a, b) => bands.indexOf(a.at(-1)!) - bands.indexOf(b.at(-1)!)))
    for (const m of magnitudes) {
      const row = rows.find((r) => `magnitude_${r.filter.toLowerCase()}` === m.quantity)!
      expect(m).toMatchObject({ value: row.flux, unit: 'mag', source: { catalog: 'simbad' } })
      expect(m.reference?.bibcode).toBe(row.bibcode)
      expect(m.basis).toBe(row.system === 'V' ? 'Vega' : row.system === 'A' ? 'AB' : undefined)
    }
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
      expectSchema(UnknownIdentifierSchema, body)
      // An id is no name, so it gets no suggestions; a name nothing resembles gets none either.
      expect(body.error.details?.suggestions ?? []).toEqual([])
    })

  it('suggests names that look like a misspelled one, and resolves none of them', async () => {
    // Each misspelling suggests the object SIMBAD gives the intended name to, first.
    const misspelled: [string, string][] = [
      ['Betelguese', 'NAME Betelgeuse'], ['Sirus', 'NAME Sirius'], ['Aldebaren', 'NAME Aldebaran'],
      ['Fomalhot', 'NAME Fomalhaut'],
    ]
    for (const [query, name] of misspelled) {
      const [intended] = await database()<{ id: string }[]>`
        select coalesce(o.merged_into, o.id) as id
        from simbad.ident i
        join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = i.oidref::text
        join astronomical_objects o on o.id = r.object_id
        where i.id = ${name}`
      if (!intended) return missing('SIMBAD')
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      expect(status, query).toBe(404)
      expectSchema(UnknownIdentifierSchema, body)
      const [first, ...rest] = body.error.details.suggestions
      expect(first.id, query).toBe(intended.id)
      expect(first.similarity, query).toBeGreaterThanOrEqual(0.3)
      for (const s of rest) expect(s.similarity, query).toBeLessThanOrEqual(first.similarity)
      expect(body.error.details.suggestions.length).toBeLessThanOrEqual(5)
    }
    // The batch resolver offers them too.
    const { body } = await postJson('/api/v1/objects/resolve', { identifiers: ['Betelguese'] })
    expect(body.data[0].status).toBe('not_found')
    expect(body.data[0].suggestions[0].name).toBe('Betelgeuse')
  })

  it('decodes percent-encoded bibcodes from the archive\'s links', async () => {
    const { body } = await api('/api/v1/objects/CoRoT-10%20b')
    const bibcodes = body.data.measurements.flatMap((m: any) => (m.reference?.bibcode ? [m.reference.bibcode] : []))
    expect(bibcodes.length).toBeGreaterThan(0)
    for (const bibcode of bibcodes) expect(bibcode).not.toContain('%')
  })

  it('derives a star\'s radius from its best angular diameter and SIMBAD\'s parallax', async () => {
    // A star the literature compilation gives no diameter for, since its diameters come first.
    const { body } = await api('/api/v1/objects/Pollux')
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
    if (!row) return missing('JMDC')
    const expected = { ld: Number(row.ld), e: Number(row.e), plx: Number(row.plx), plx_err: Number(row.plx_err) }

    expectSchema(ObjectResponseSchema, body)
    const [radius, distance, ...others] = body.data.derived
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
    // The distance from the Sun is the one the radius was computed at.
    expect(distance).toMatchObject({ quantity: 'distance', unit: 'pc', method: 'parallax', inputs: [parallax] })
    expect(distance.value).toBeCloseTo(1000 / expected.plx, 9)
  })

  it('falls back on JSDC\'s estimated diameter, under its own method, without a measured one', async () => {
    // The rules, in SQL: the brightest star with JSDC's diameter (with an error and a
    // chi-square of at most 5), no measured diameter (no JMDC or literature record), and
    // SIMBAD's parallax at 5 sigma or better. Nor an Exoplanet Archive record, whose
    // published radius would come before the estimate.
    const [row] = await database()<Record<'id' | 'ld' | 'e' | 'plx' | 'plx_err', number | string>[]>`
      select r.object_id as id, j."LDD" as ld, j."e_LDD" as e, b.plx_value as plx, b.plx_err
      from jsdc.stars j
      join object_catalog_records r on r.catalog_id = 'jsdc' and r.record_key = j."Name"
      join lateral (
        select s.record_key from object_catalog_records s
        where s.object_id = r.object_id and s.catalog_id = 'simbad'
        order by s.confidence desc, s.record_key limit 1
      ) s on true
      join simbad.basic b on b.oid = s.record_key::bigint
      where j."Vmag" < 3 and j."LDD" > 0 and j."e_LDD" > 0 and j."LDDCHI" <= 5
        and b.plx_err > 0 and b.plx_value >= 5 * b.plx_err
        and not exists (select 1 from object_catalog_records m
                        where m.object_id = r.object_id
                          and m.catalog_id in ('jmdc', 'literature', 'nasa-exoplanet-archive'))
      order by j."Vmag", j."Name"
      limit 1`
    if (!row) return missing('JSDC')
    const expected = { ld: Number(row.ld), e: Number(row.e), plx: Number(row.plx), plx_err: Number(row.plx_err) }
    const { body } = await api(`/api/v1/objects/${row.id}`)

    expectSchema(ObjectResponseSchema, body)
    const [radius, distance, ...others] = body.data.derived
    expect(others).toEqual([])
    expect(radius.method).toBe('estimated_angular_diameter_and_parallax')
    const value = (expected.ld / expected.plx) * 149_597_870.7 / (2 * 695_700)
    expect(radius.value).toBeCloseTo(value, 9)
    expect(radius.uncertainty.value).toBeCloseTo(value * Math.hypot(expected.e / expected.ld, expected.plx_err / expected.plx), 9)

    const [diameter, parallax] = radius.inputs
    expect(body.data.measurements).toContainEqual(diameter)
    expect(body.data.measurements).toContainEqual(parallax)
    expect(diameter).toMatchObject({
      quantity: 'angular_diameter_limb_darkened_estimated', value: expected.ld, source: { catalog: 'jsdc' },
    })
    expect(distance).toMatchObject({ quantity: 'distance', method: 'parallax', inputs: [parallax] })
    expect(body.data.measurements).toContainEqual(expect.objectContaining({
      quantity: 'angular_diameter_estimate_chi2', source: expect.objectContaining({ catalog: 'jsdc' }),
    }))
    // JSDC's diameter is never listed as a measured one.
    expect(body.data.measurements.filter((m: any) => m.source.catalog === 'jsdc').map((m: any) => m.quantity)
      .sort()).toEqual(['angular_diameter_estimate_chi2', 'angular_diameter_limb_darkened_estimated'])
  })

  it('leaves a published radius to stand where JSDC only estimates the diameter', async () => {
    // Stars with the archive's record and JSDC's, and no measured diameter.
    const stars = await database()<{ id: string }[]>`
      select r.object_id as id
      from object_catalog_records r
      join jsdc.stars j on j."Name" = r.record_key
      where r.catalog_id = 'jsdc' and j."LDD" > 0 and j."e_LDD" > 0 and j."LDDCHI" <= 5
        and exists (select 1 from object_catalog_records a
                    where a.object_id = r.object_id and a.catalog_id = 'nasa-exoplanet-archive')
        and not exists (select 1 from object_catalog_records m
                        where m.object_id = r.object_id and m.catalog_id in ('jmdc', 'literature'))
      order by j."Vmag", j."Name"
      limit 20`
    let published = 0
    for (const { id } of stars) {
      const { body } = await api(`/api/v1/objects/${id}`)
      expectSchema(ObjectResponseSchema, body)
      const has = body.data.measurements.some((m: any) =>
        m.quantity === 'radius' && m.unit === 'R_sun' && !m.limit && m.value > 0)
      if (!has) continue
      published += 1
      // The estimate is still listed; no radius is computed from it.
      expect(body.data.measurements.map((m: any) => m.quantity)).toContain('angular_diameter_limb_darkened_estimated')
      expect(body.data.derived.map((d: any) => d.quantity)).not.toContain('radius')
    }
    if (published === 0) return missing('a planet host with a published radius and an estimated diameter')
  })

  it('lists the diameters whose errors JMDC miscopied, but computes no radius from them', async () => {
    const { body } = await api('/api/v1/objects/Canopus')
    const rows = body.data.measurements.filter((m: any) =>
      m.source.catalog === 'jmdc' && m.reference?.bibcode === MISCOPIED_ERRORS)
    if (rows.length === 0) return missing('JMDC')
    // As the catalog publishes it: 6.92 ± 0.0011 mas, where the paper has 6.92(11).
    expect(rows).toContainEqual(expect.objectContaining({
      quantity: 'angular_diameter_limb_darkened', value: 6.92, uncertainty: { kind: 'symmetric', value: 0.0011 },
    }))
    const radius = body.data.derived.find((d: any) => d.quantity === 'radius')
    expect(radius.method).toBe('angular_diameter_and_parallax')
    expect(radius.inputs[0]).not.toMatchObject({ source: { catalog: 'jmdc' }, reference: { bibcode: MISCOPIED_ERRORS } })
    // The compilation has the paper's own error, after a more precise width.
    const [held] = await database()`select 1 from literature.entries where star = 'HD 45348' limit 1`
    if (!held) return missing('the compilation\'s Canopus')
    expect(radius.inputs[0]).toMatchObject({ value: 7.184, source: { catalog: 'literature' } })
    expect(body.data.measurements).toContainEqual(expect.objectContaining({
      quantity: 'angular_diameter_limb_darkened', value: 6.92, uncertainty: { kind: 'symmetric', value: 0.11 },
      source: expect.objectContaining({ catalog: 'literature' }),
    }))
  })

  it('gives Alpha Centauri, Capella and Algol the sizes papers measured for them', async () => {
    const [held] = await database()`select 1 from literature.entries where star = '* bet Per' limit 1`
    if (!held) return missing('the compilation\'s Algol')
    const derived = async (name: string) => {
      const { body } = await api(`/api/v1/objects/${enc(name)}`)
      const of = (quantity: string) => body.data.derived.find((d: any) => d.quantity === quantity)
      return { body, radius: of('radius'), distance: of('distance') }
    }
    for (const [name, parallax, size] of [
      ['Alpha Centauri A', 750.81, 1.2175], ['Alpha Centauri B', 750.81, 0.8591], ['Capella', 75.994, 11.98],
    ] as const) {
      const { radius, distance } = await derived(name)
      expect(radius.inputs.map((m: any) => m.source.catalog), name).toEqual(['literature', 'literature'])
      expect(radius.value / size, name).toBeCloseTo(1, 2)
      expect(distance.value, name).toBeCloseTo(1000 / parallax, 9)
    }
    // Algol's radius is Baron et al. 2012's: JSDC's estimate takes three stars' light for one's.
    const algol = await derived('Algol')
    expect(algol.radius).toBeUndefined()
    expect(algol.body.data.measurements).toContainEqual(expect.objectContaining({
      quantity: 'radius', value: 2.73, source: expect.objectContaining({ catalog: 'literature' }),
    }))
  })

  it('uses the literature compilation\'s diameter first, and its radius recomputes from its inputs', async () => {
    // Every star in the compilation with a diameter, as the file names it.
    const stars = await database()<{ star: string }[]>`
      select distinct star from literature.entries
      where quantity = 'angular_diameter_limb_darkened' and error is not null`
    if (stars.length === 0) return missing('the compilation')
    for (const { star } of stars) {
      const { status, body } = await api(`/api/v1/objects/${enc(star)}`)
      expect(status, star).toBe(200)
      expectSchema(ObjectResponseSchema, body)
      const [radius] = body.data.derived
      // No distance listed for it (mu Cep): no radius from its diameter.
      if (!radius || radius.method === 'luminosity_and_temperature') continue
      const [diameter, distance] = radius.inputs
      expect(diameter.source.catalog, star).toBe('literature')
      expect(body.data.measurements).toContainEqual(diameter)
      expect(body.data.measurements).toContainEqual(distance)
      const k = 149_597_870.7 / (2 * 695_700)
      const expected = distance.quantity === 'parallax'
        ? diameter.value / distance.value * k
        : diameter.value * distance.value * (distance.unit === 'pc' ? 1e-3 : 1) * k
      expect(radius.value, star).toBeCloseTo(expected, 9)
      expect(radius.method).toBe(distance.quantity === 'parallax'
        ? 'angular_diameter_and_parallax' : 'angular_diameter_and_distance')
    }
  })

  it('resolves every curated name to its object, and names the object by its display name', async () => {
    // ingest/curated/names.toml: each entry's `object` is an identifier the object already has.
    const names = await database()<{ object: string; name: string; display: boolean }[]>`
      select object, name, display from names.entries order by source_row`
    for (const { object, name, display } of names) {
      const named = await api(`/api/v1/objects/${enc(object)}`)
      const aliased = await api(`/api/v1/objects/${enc(name)}`)
      expect(named.status, object).toBe(200)
      expect(aliased.status, name).toBe(200)
      expect(aliased.body.data.id, name).toBe(named.body.data.id)
      if (display) {
        expect(named.body.data.canonical_name, name).toBe(name)
      } else {
        expect(aliased.body.metadata.resolution.namespace, name).toBe('popular_name')
      }
    }
  })

  /** The object a SIMBAD identifier, written as SIMBAD writes it, is linked to. */
  const linked = async (simbadId: string) => {
    const [row] = await database()<{ id: string }[]>`
      select coalesce(o.merged_into, o.id) as id
      from simbad.ident i
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = i.oidref::text
      join astronomical_objects o on o.id = r.object_id
      where i.normalized = normalize_identifier(${simbadId}) and i.id = ${simbadId}`
    return row?.id
  }

  it('prefers an object with a position to an empty SIMBAD record of the same name', async () => {
    // Each star's identifier, and the leftover record beside it (db/migrations/0029).
    const cases: [string[], string, string][] = [
      [['alpha Aurigae', 'alf Aur', 'α Aur', 'ALPHA AURIGAE'], '*  13 Aur', 'V* alf Aur'],
      [['delta Lyrae', 'del Lyr'], '* del02 Lyr', 'V* del Lyr'],
      [['delta1 Orionis', 'δ1 Ori'], 'NAME Mintaka', 'V* del01 Ori'],
      [['pi Gruis', 'π Gru'], '* pi.01 Gru', 'V* pi. Gru'],
      [['NGC 4258'], 'M 106', 'NAME NGC 4258*'],
    ]
    if (!(await linked('NAME Mintaka'))) return missing('SIMBAD')
    for (const [queries, star, leftover] of cases) {
      const [wanted, empty] = [await linked(star), await linked(leftover)]
      expect(wanted, star).toBeDefined()
      expect(empty, leftover).toBeDefined()
      const { body: batch } = await postJson('/api/v1/objects/resolve', { identifiers: queries })
      for (const [i, query] of queries.entries()) {
        const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
        expect(status, query).toBe(200)
        expect(body.data.id, query).toBe(wanted)
        // The leftover stays among the candidates.
        expect(body.metadata.resolution.other_candidates.map((c: any) => c.id), query).toContain(empty)
        expect(batch.data[i].object.id, query).toBe(wanted)
      }
      // As SIMBAD writes it, the leftover's own identifier still finds it.
      if (leftover.startsWith('V*')) {
        expect((await api(`/api/v1/objects/${enc(leftover)}`)).body.data.id, leftover).toBe(empty)
      }
    }
  })

  it('finds the pairs and components SIMBAD has no name for, and gives 30 Doradus to the nebula', async () => {
    if (!(await linked('NAME Mintaka'))) return missing('SIMBAD')
    for (const [query, id] of [
      ['40 Eridani A', '* omi02 Eri'], ['40 Eri A', '* omi02 Eri'], ['beta Cygni', 'NAME Albereo'],
      ['Albireo A', 'NAME Albereo'], ['Albireo B', '* bet02 Cyg'], ['epsilon Lyrae', '* eps02 Lyr'],
      ['zeta Reticuli', '* zet02 Ret'], ['30 Doradus', 'NAME Tarantula Nebula'],
      ['30 Dor', 'NAME Tarantula Nebula'],
    ]) {
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      expect(status, query).toBe(200)
      expect(body.data.id, query).toBe(await linked(id))
    }
    const { body } = await api('/api/v1/objects/30%20Doradus')
    expect(body.metadata.resolution.other_candidates.map((c: any) => c.canonical_name)).toContain('R136')
  })

  it('resolves every name the IAU approved, by SIMBAD\'s NAME-IAU, and shows six stars by theirs', async () => {
    const iau = await database()<{ name: string; id: string }[]>`
      select simbad_display_name(i.id) as name, coalesce(o.merged_into, o.id) as id
      from simbad.ident i
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = i.oidref::text
      join astronomical_objects o on o.id = r.object_id
      where i.namespace = 'name-iau'
      order by i.id`
    if (iau.length === 0) return missing('SIMBAD\'s IAU names')
    for (let at = 0; at < iau.length; at += 100) {
      const some = iau.slice(at, at + 100)
      const { body } = await postJson('/api/v1/objects/resolve', { identifiers: some.map((n) => n.name) })
      for (const [i, n] of some.entries()) expect(body.data[i].object?.id, n.name).toBe(n.id)
    }
    // An exoplanet's host keeps the designation it's known by.
    expect((await api('/api/v1/objects/Malmok')).body.data.canonical_name).toBe('WASP-39')
    for (const [name, was, hip] of [
      ['Rigil Kentaurus', 'Rigel Kentaurus', 'HIP 71683'], ['Hadar', 'Agena', 'HIP 68702'],
      ['Alkaid', 'Alcaid', 'HIP 67301'], ['Alpheratz', 'Sirrah', 'HIP 677'], ['Meissa', 'Heka', '* lam Ori'],
      ['Celaeno', 'Celeno', 'HIP 17489'],
    ]) {
      for (const query of [name, was, hip]) {
        expect((await api(`/api/v1/objects/${enc(query)}`)).body.data.canonical_name, query).toBe(name)
      }
    }
  })

  it('names Kepler-90\'s planets as their star, and types Sgr A* a black hole', async () => {
    const { body } = await api('/api/v1/objects/Kepler-90/planets')
    expect(body.data.map((p: any) => p.canonical_name).sort())
      .toEqual([...'bcdefghi'].map((letter) => `Kepler-90 ${letter}`))
    expect((await api('/api/v1/objects/KOI-351%20h')).body.data.canonical_name).toBe('Kepler-90 h')

    const sgr = (await api('/api/v1/objects/Sgr%20A*')).body.data
    expect(sgr.object_type).toBe('black_hole')
    expect(sgr.object_type_source.catalog).toBe('names')
    const types = (await api('/api/v1/objects/Sgr%20A*/classifications')).body.metadata.current_types
    expect(JSON.stringify(types)).toContain('black_hole')
  })

  it('reads mu and nu as Greek letters unless they are written in capitals, as variable stars are', async () => {
    // mu Cephei, the Garnet Star, and the unrelated Cepheid MU Cep share the key 'mu cep'.
    const rows = await database()<{ main_id: string; id: string }[]>`
      select b.main_id, coalesce(o.merged_into, o.id) as id
      from simbad.basic b
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = b.oid::text
      join astronomical_objects o on o.id = r.object_id
      where b.main_id in ('* mu. Cep', 'V* MU Cep')`
    if (rows.length < 2) return missing('SIMBAD')
    const star = rows.find((r) => r.main_id === '* mu. Cep')!.id
    const cepheid = rows.find((r) => r.main_id === 'V* MU Cep')!.id
    const expected: [string, string][] = [
      ['Mu Cephei', star], ['mu Cep', star], ['mu. Cep', star], ['μ Cep', star],
      ['μ Cephei', star], ['MU Cep', cepheid], ['V* MU Cep', cepheid], ['MU Cephei', cepheid],
    ]
    for (const [query, id] of expected) {
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      expect(status, query).toBe(200)
      expect(body.data.id, query).toBe(id)
    }
    // The other reading stays offered.
    const { body } = await api(`/api/v1/objects/${enc('Mu Cephei')}`)
    expect(body.metadata.resolution.other_candidates.map((c: any) => c.id)).toContain(cepheid)
  })

  it('reads CL before a constellation as a variable star\'s name, and before anything else as the cluster marker', async () => {
    // GCVS's CL Ori, which normalizing once read as 'Cl', SIMBAD's cluster marker, before Ori
    // alone (db/migrations/0025): "Orion" resolved to it.
    const rows = await database()<{ main_id: string; id: string }[]>`
      select b.main_id, coalesce(o.merged_into, o.id) as id
      from simbad.basic b
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = b.oid::text
      join astronomical_objects o on o.id = r.object_id
      where b.main_id in ('V* CL Ori', 'V* CL CMa')`
    if (rows.length < 2) return missing('SIMBAD')
    const ori = rows.find((r) => r.main_id === 'V* CL Ori')!.id
    const cma = rows.find((r) => r.main_id === 'V* CL CMa')!.id
    const expected: [string, string][] = [
      ['CL Ori', ori], ['V* CL Ori', ori], ['CL Orionis', ori], ['cl ori', ori],
      ['CL CMa', cma], ['CL Canis Majoris', cma],
    ]
    for (const [query, id] of expected) {
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      expect(status, query).toBe(200)
      expect(body.data.id, query).toBe(id)
    }
    for (const query of ['Orion', 'Ori', 'Canis Majoris']) {
      const { status, body } = await api(`/api/v1/objects/${enc(query)}`)
      if (status === 200) expect(body.data.id, query).not.toBe(query === 'Canis Majoris' ? cma : ori)
    }
    // The cluster marker is still dropped before a cluster's catalog name.
    const [{ same }] = await database()<{ same: boolean }[]>`
      select normalize_identifier('Cl Melotte 22') = normalize_identifier('Melotte 22') as same`
    expect(same).toBe(true)
  })

  it('matches a name loosely, without its spaces and dashes, only when nothing matches exactly', async () => {
    // The curated display names with punctuation: "Stephenson 2-18", "Westerlund 1-26". Not
    // where a zero follows the dash ("WISE 0855-0714"): a loose key drops each number's leading
    // zeros, so without the dash the two numbers are one with another key.
    const names = await database()<{ identifier: string; object_id: string }[]>`
      select identifier, object_id from object_identifiers
      where namespace = 'display_name' and identifier ~ '[0-9]-[1-9]' order by identifier`
    if (names.length === 0) return missing('the compilation')
    for (const { identifier, object_id } of names) {
      const exact = await api(`/api/v1/objects/${enc(identifier)}`)
      expect(exact.body.metadata.resolution.match, identifier).not.toBe('loose')
      for (const variant of [identifier.replace(/-/g, ''), identifier.replace(/-/g, ' ')]) {
        const { status, body } = await api(`/api/v1/objects/${enc(variant)}`)
        expect(status, variant).toBe(200)
        expect(body.data.id, variant).toBe(object_id)
        expect(body.metadata.resolution.match, variant).toBe('loose')
        expect(body.metadata.resolution.matched_identifier, variant).toBe(identifier)
      }
    }
  })

  it('breaks a tie for the object cited at least 10 times as often, and says so', async () => {
    // "M 87" names the galaxy (7,986 publications in SIMBAD) and a variable star (SV* M 87).
    const [galaxy] = await database()<{ id: string; nbref: number }[]>`
      select coalesce(o.merged_into, o.id) as id, b.nbref
      from simbad.basic b
      join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = b.oid::text
      join astronomical_objects o on o.id = r.object_id
      where b.main_id = 'M  87'`
    if (!galaxy) return missing('SIMBAD')
    const { status, body } = await api(`/api/v1/objects/${enc('M 87')}`)
    expect(status).toBe(200)
    expectSchema(ObjectResponseSchema, body)
    expect(body.data.id).toBe(galaxy.id)
    const resolution = body.metadata.resolution
    if (resolution.chosen_by === 'citations') {
      const [next] = resolution.other_candidates
      expect(galaxy.nbref).toBeGreaterThanOrEqual(10 * Math.max(next.citations ?? 0, 1))
    }
  })

  it('derives no radius for an object without the inputs', async () => {
    for (const name of ['M 31', 'TRAPPIST-1 e']) {
      const { body } = await api(`/api/v1/objects/${enc(name)}`)
      expect(body.data.derived.filter((d: any) => d.quantity === 'radius'), name).toEqual([])
    }
  })

  it('derives no distance for an object with no usable parallax or published distance', async () => {
    const { body } = await api(`/api/v1/objects/${enc('M 31')}`)
    const usable = body.data.measurements.filter((m: any) =>
      (m.quantity === 'parallax' && m.uncertainty?.value > 0 && m.value >= 5 * m.uncertainty.value)
      || m.quantity === 'distance')
    if (usable.length === 0) expect(body.data.derived).toEqual([])
  })

  it('gives the distance from the Sun of a star with no radius, from its parallax', async () => {
    // TRAPPIST-1 e's host: the archive's and SIMBAD's parallaxes; SIMBAD's leads.
    const { body } = await api(`/api/v1/objects/${enc('TRAPPIST-1')}`)
    const distance = body.data.derived.find((d: any) => d.quantity === 'distance')
    expect(distance.method).toBe('parallax')
    const [input] = distance.inputs
    expect(body.data.measurements).toContainEqual(input)
    expect(input.source.catalog).toBe('simbad')
    expect(distance.value).toBeCloseTo(1000 / input.value, 9)
    expect(distance.uncertainty.value).toBeCloseTo(1000 / input.value * input.uncertainty.value / input.value, 9)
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
    if (!row) return missing('an object with no position')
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
