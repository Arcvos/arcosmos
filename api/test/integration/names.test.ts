import { afterAll, describe, expect, it } from 'vitest'
import { NamesResponseSchema } from '../../src/v1/names.ts'
import { api, closeDatabase, database, describeWithDatabase, expectSchema } from '../helpers.ts'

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
    if (!betelgeuse) return // SIMBAD isn't loaded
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
    if (!proxima) return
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
