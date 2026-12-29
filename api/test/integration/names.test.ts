import { afterAll, describe, expect, it } from 'vitest'
import { NamesResponseSchema } from '../../src/v1/names.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema, missing } from '../helpers.ts'

afterAll(closeDatabase)

const enc = encodeURIComponent

/** The object SIMBAD gives a name (a 'NAME ...' identifier), or undefined without SIMBAD. */
async function objectNamed(name: string): Promise<string | undefined> {
  const [row] = await database()<{ id: string }[]>`
    select coalesce(o.merged_into, o.id) as id
    from simbad.ident i
    join object_catalog_records r on r.catalog_id = 'simbad' and r.record_key = i.oidref::text
    join astronomical_objects o on o.id = r.object_id
    where i.id = ${name}`
  return row?.id
}

describeWithDatabase('GET /names', () => {
  it('completes a name from its start, most studied first', async () => {
    const betelgeuse = await objectNamed('NAME Betelgeuse')
    if (!betelgeuse) return missing('SIMBAD\'s Betelgeuse')
    const { status, body } = await api(`/api/v1/names?q=${enc('Betel')}`)
    expect(status).toBe(200)
    expectSchema(NamesResponseSchema, body)
    expect(body.data[0]).toMatchObject({ name: 'Betelgeuse', match: 'prefix', query: 'Betelgeuse' })
    expect(body.data[0].object.id).toBe(betelgeuse)
    expect(body.metadata.query).toEqual({ q: 'Betel', limit: 8 })

    const many = await api(`/api/v1/names?q=Pro&limit=5`)
    expect(many.body.data.length).toBeLessThanOrEqual(5)
    const prefixes = many.body.data.filter((c: any) => c.match === 'prefix')
    for (let i = 1; i < prefixes.length; i++) {
      expect(prefixes[i - 1].citations ?? -1).toBeGreaterThanOrEqual(prefixes[i].citations ?? -1)
    }
  })

  it('completes a word inside a name, an alias, and a typo', async () => {
    const proxima = await objectNamed('NAME Proxima Centauri')
    if (!proxima) return missing('SIMBAD\'s Proxima Centauri')
    const word = await api(`/api/v1/names?q=${enc('Centauri')}&limit=20`)
    expect(word.body.data.map((c: any) => c.object.id)).toContain(proxima)

    const garnet = await api(`/api/v1/names?q=${enc('Garnet')}`)
    const [first] = garnet.body.data
    expect(first.name).toMatch(/Garnet Star/)
    expect((await api(`/api/v1/objects/${enc(first.query)}`)).body.data.id).toBe(first.object.id)

    const typo = await api(`/api/v1/names?q=${enc('Betelgu')}`)
    expect(typo.body.data[0]).toMatchObject({ name: 'Betelgeuse', match: 'similar' })
  })

  it('gives a query that resolves to each completion\'s own object', async () => {
    for (const q of ['Fomalhaut', 'Sir', 'Proxima', 'Steph']) {
      const { body } = await api(`/api/v1/names?q=${enc(q)}&limit=10`)
      for (const c of body.data) {
        const resolved = await api(`/api/v1/objects/${enc(c.query)}`)
        expect(resolved.status, `${q}: ${c.name} -> ${c.query}`).toBe(200)
        expect(resolved.body.data.id, `${q}: ${c.name} -> ${c.query}`).toBe(c.object.id)
      }
    }
  })

  // Popular searches, spelled as people type them: the first name offered is the object the
  // search resolves to, so picking it and pressing Enter agree. "VY Canis Majoris" offered
  // its components first, and "UY Scuti" the look-alike UYSO 1.
  const POPULAR = [
    'UY Scuti', 'VY Canis Majoris', 'Eta Carinae', 'Alpha Centauri', 'R Leporis', 'Mu Cephei', 'Wolf 359',
    'NML Cygni', '61 Cygni', 'T Coronae Borealis', 'Rho Cassiopeiae', 'Epsilon Eridani', 'Tau Ceti', 'Delta Cephei',
    'Betelgeuse', 'Garnet Star', 'Stephenson 2-18', 'Barnard\'s Star', 'Polaris', 'VV Cephei', 'Zeta Ophiuchi',
  ]

  /** That `q` resolves, and the first name offered for it is the object it resolves to. */
  async function expectOfferedFirst(q: string) {
    const object = await api(`/api/v1/objects/${enc(q)}`)
    expect(object.status, q).toBe(200)
    const { body } = await api(`/api/v1/names?q=${enc(q)}`)
    expect(body.data[0]?.object.id, q).toBe(object.body.data.id)
    expect(body.data.filter((c: any) => c.match === 'similar'), q).toEqual([])
  }

  it('offers what a popular search resolves to first', async () => {
    if (!(await objectNamed('NAME Betelgeuse'))) return missing('SIMBAD\'s Betelgeuse')
    for (const q of POPULAR) await expectOfferedFirst(q)
  })

  // Names the curated names give (ingest/curated/names.toml): SIMBAD writes Cygnus X-1 as the
  // X-ray source "X Cyg X-1", has no Tabby's Star, and shows the Eagle Nebula as Star Queen.
  const CURATED = [
    'Cygnus X-1', 'Tabby\'s Star', 'Lalande 21185', 'Hind\'s Crimson Star', 'Eagle Nebula', 'Crab Nebula',
    'Andromeda Galaxy', 'Sombrero Galaxy', 'Omega Centauri', 'Kepler-90', 'WR 104', 'Gaia BH1',
    '30 Doradus', 'Hadar', 'Beta Cygni', 'Kepler-90 h',
  ]

  it('offers a curated name first, and shows the object by its display name', async () => {
    const [{ loaded }] = await database()<{ loaded: boolean }[]>`
      select to_regclass('names.entries') is not null as loaded`
    if (!loaded || !(await objectNamed('NAME Betelgeuse'))) return missing('SIMBAD\'s Betelgeuse')
    for (const q of CURATED) await expectOfferedFirst(q)
    const eagle = await api(`/api/v1/objects/${enc('Star Queen')}`)
    expect(eagle.body.data.canonical_name).toBe('Eagle Nebula')
  })

  it('completes a designation written out, from its start', async () => {
    if (!(await objectNamed('NAME Betelgeuse'))) return missing('SIMBAD\'s Betelgeuse')
    for (const [typed, whole] of [['UY Scu', 'UY Scuti'], ['VY Canis', 'VY Canis Majoris'], ['Eta Car', 'Eta Carinae'],
      ['Rho Cass', 'Rho Cassiopeiae'], ['T Coronae', 'T Coronae Borealis'], ['UY Sct', 'UY Scuti']]) {
      const object = await api(`/api/v1/objects/${enc(whole)}`)
      const { body } = await api(`/api/v1/names?q=${enc(typed)}`)
      expectSchema(NamesResponseSchema, body)
      expect(body.data.map((c: any) => c.object.id), typed).toContain(object.body.data.id)
    }
  })

  it('offers the IAU\'s names, and a star once where an empty SIMBAD record shares its designation', async () => {
    if (!(await objectNamed('NAME Betelgeuse'))) return missing('SIMBAD\'s Betelgeuse')
    const malmok = (await api('/api/v1/names?q=Malm')).body.data
    expect(malmok[0]).toMatchObject({ name: 'Malmok', query: 'Malmok', object: { canonical_name: 'WASP-39' } })
    const { body } = await api(`/api/v1/names?q=${enc('Alpha Aurig')}`)
    expect(body.data.map((c: any) => [c.name, c.object.canonical_name])).toEqual([['Alpha Aurigae', 'Capella']])
  })

  it('offers a designation no name holds once it is typed whole', async () => {
    const object = await api(`/api/v1/objects/${enc('HD 206936')}`)
    if (object.status !== 200) return missing('HD 206936')
    const { body } = await api(`/api/v1/names?q=${enc('HD 206936')}`)
    expectSchema(NamesResponseSchema, body)
    expect(body.data[0]).toMatchObject({ match: 'resolved', query: 'HD 206936' })
    expect(body.data[0].object.id).toBe(object.body.data.id)
    expect(body.data.filter((c: any) => c.match === 'similar')).toEqual([])
  })

  it('doesn\'t offer a loose match, nor a name that resolves to nothing, as resolved', async () => {
    if (!(await objectNamed('NAME Betelgeuse'))) return missing('SIMBAD\'s Betelgeuse')
    // "Stephenson 218" resolves to Stephenson 2-18 by its letters alone; "Betel" by them would
    // be the variable BE Tel, and "Orion" was the variable CL Ori (db/migrations/0025).
    for (const q of ['Stephenson 218', 'Betel', 'Orion']) {
      const { body } = await api(`/api/v1/names?q=${enc(q)}`)
      expect(body.data.filter((c: any) => c.match === 'resolved'), q).toEqual([])
    }
  })

  it('writes every designation so that it normalizes as SIMBAD\'s does', async () => {
    const [{ count }] = await database()<{ count: number }[]>`
      select count(*)::int as count from name_lookup
      where designation and normalize_identifier(written) <> norm`
    expect(count).toBe(0)
  })

  it('needs two letters or digits, and checks its parameters', async () => {
    expect((await api('/api/v1/names?q=B')).body.data).toEqual([])
    expect((await api('/api/v1/names?q=%20')).status).toBe(400)
    expect((await api('/api/v1/names?q=Betel&limit=21')).status).toBe(400)
    expect((await api('/api/v1/names')).status).toBe(400)
  })
})

describe('GET /names without a database', () => {
  it('rejects a query it can\'t search', async () => {
    expect((await api('/api/v1/names?q=Betel&limit=0')).status).toBe(400)
  })
})
