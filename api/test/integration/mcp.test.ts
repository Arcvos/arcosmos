// The MCP tools against the loaded database: each tool's answer holds what its route
// answers, compared with the route called directly, never with counts written here. The
// summaries' sizes are measured too, since a summary that grows past a model's budget
// fails as surely as a wrong one.
import { expect, it } from 'vitest'
import { api, describeWithDatabase, postJson } from '../helpers.ts'
import { callTool } from '../mcp.ts'

/** The most a summary of one well-known object may take, about 5,000 tokens. */
const OBJECT_SUMMARY_MAX = 18_000

const enc = encodeURIComponent

describeWithDatabase('get_object', () => {
  it('summarizes the object the route finds, with one value of each quantity', async () => {
    const rest = await api(`/api/v1/objects/${enc('Proxima Centauri')}`)
    const { isError, value, text } = await callTool('get_object', { identifier: 'Proxima Centauri' })
    expect(isError).toBe(false)
    expect(value.object).toMatchObject({ id: rest.body.data.id, name: rest.body.data.canonical_name, type: rest.body.data.object_type })
    const quantities = [...new Set(rest.body.data.measurements.map((m: any) => m.quantity))]
    expect(Object.keys(value.values)).toEqual(quantities)
    // Each value is one of the route's, as published.
    for (const [quantity, v] of Object.entries<any>(value.values)) {
      const published = rest.body.data.measurements.filter((m: any) => m.quantity === quantity)
      expect(published.some((m: any) => m.value === v.value && m.source.catalog === v.catalog), quantity).toBe(true)
      expect(v.others ?? 0, quantity).toBe(published.length - 1)
    }
    expect(value.catalogs.map((c: any) => c.id)).toEqual(rest.body.metadata.catalogs.map((c: any) => c.id))
    expect(text.length).toBeLessThan(OBJECT_SUMMARY_MAX)
    expect(text.length).toBeLessThan(JSON.stringify(rest.body).length / 2)
  })

  it('gives the route\'s answer as sent with detail full', async () => {
    const rest = await api('/api/v1/objects/Betelgeuse')
    const { value } = await callTool('get_object', { identifier: 'Betelgeuse', detail: 'full' })
    expect({ ...value, metadata: { ...value.metadata, generated_at: null } })
      .toEqual({ ...rest.body, metadata: { ...rest.body.metadata, generated_at: null } })
  })

  it('gives every value of the quantities asked for', async () => {
    const rest = await api(`/api/v1/objects/${enc('Proxima Centauri')}`)
    const { value } = await callTool('get_object', { identifier: 'Proxima Centauri', quantities: ['parallax'] })
    const parallaxes = rest.body.data.measurements.filter((m: any) => m.quantity === 'parallax')
    expect(value.values.parallax.map((v: any) => [v.value, v.catalog])).toEqual(parallaxes.map((m: any) => [m.value, m.source.catalog]))
  })

  it('passes on an ambiguous name\'s candidates and a misspelling\'s suggestions', async () => {
    const ambiguous = await callTool('get_object', { identifier: 'tau CMa' })
    expect(ambiguous.isError).toBe(true)
    expect(ambiguous.value.error.code).toBe('ambiguous_identifier')
    expect(ambiguous.value.error.details.candidates.length).toBeGreaterThan(1)
    const misspelled = await callTool('get_object', { identifier: 'Betelguese' })
    expect(misspelled.value.error.code).toBe('not_found')
    expect(misspelled.value.error.details.suggestions[0].name).toBe('Betelgeuse')
  })
})

describeWithDatabase('get_system', () => {
  it('lists the stars and planets the route does', async () => {
    const rest = await api('/api/v1/objects/TRAPPIST-1/system')
    const { value } = await callTool('get_system', { identifier: 'TRAPPIST-1' })
    expect(value.stars.map((s: any) => s.id)).toEqual(rest.body.data.stars.map((s: any) => s.object.id))
    expect(value.stars.map((s: any) => s.planets.map((p: any) => p.name)))
      .toEqual(rest.body.data.stars.map((s: any) => s.planets.map((p: any) => p.canonical_name)))
  })

  it('refuses a galaxy as the route does', async () => {
    const { isError, value } = await callTool('get_system', { identifier: 'M 31' })
    expect(isError).toBe(true)
    expect(value.error.code).toBe('not_a_system')
  })
})

describeWithDatabase('the searches', () => {
  it('search_exoplanets finds what the route finds, page by page', async () => {
    const rest = await api('/api/v1/exoplanets?distance_max=50%20ly&radius_max=1.6%20R_earth&limit=5')
    const first = await callTool('search_exoplanets', { distance_max: '50 ly', radius_max: '1.6 R_earth', limit: 5 })
    expect(first.value.planets.map((p: any) => p.name)).toEqual(rest.body.data.map((p: any) => p.name))
    expect(first.value.page).toEqual({ total: rest.body.metadata.page.total, next_cursor: rest.body.metadata.page.next_cursor })
    const restNext = await api(`/api/v1/exoplanets?distance_max=50%20ly&radius_max=1.6%20R_earth&limit=5&cursor=${rest.body.metadata.page.next_cursor}`)
    const next = await callTool('search_exoplanets', {
      distance_max: '50 ly', radius_max: '1.6 R_earth', limit: 5, cursor: first.value.page.next_cursor,
    })
    expect(next.value.planets.map((p: any) => p.name)).toEqual(restNext.body.data.map((p: any) => p.name))
  })

  it('search_exoplanets searches by the host\'s derived distance', async () => {
    const rest = await api('/api/v1/exoplanets?host_distance_max=10%20pc&sort=host_distance&limit=5')
    const { value } = await callTool('search_exoplanets', { host_distance_max: '10 pc', sort: 'host_distance', limit: 5 })
    expect(value.planets.map((p: any) => [p.name, p.host_distance.value, p.host_distance.inputs[0].catalog]))
      .toEqual(rest.body.data.map((p: any) => [p.name, p.host_distance.value, p.host_distance.inputs[0].source.catalog]))
    expect(value.page.total).toBe(rest.body.metadata.page.total)
  })

  it('search_exoplanets sends lists as the route takes them', async () => {
    const rest = await api('/api/v1/exoplanets?discovery_method=imaging,astrometry&mass_basis=mass&limit=10')
    const { value } = await callTool('search_exoplanets', { discovery_method: ['imaging', 'astrometry'], mass_basis: ['mass'], limit: 10 })
    expect(value.page.total).toBe(rest.body.metadata.page.total)
  })

  it('search_stars finds what the route finds', async () => {
    const rest = await api('/api/v1/stars?distance_max=5%20pc&has_planets=true&limit=10')
    const { value } = await callTool('search_stars', { distance_max: '5 pc', has_planets: true, limit: 10 })
    expect(value.stars.map((s: any) => s.id)).toEqual(rest.body.data.map((s: any) => s.object?.id ?? null))
    expect(value.page.total).toBe(rest.body.metadata.page.total)
  })

  it('stars_near searches around an object or a point as the routes do', async () => {
    const rest = await api(`/api/v1/objects/${enc('Proxima Centauri')}/nearby?radius=10%20ly&limit=${20}`)
    const { value } = await callTool('stars_near', { identifier: 'Proxima Centauri', radius: '10 ly' })
    expect(value.stars.map((s: any) => s.id)).toEqual(rest.body.data.map((s: any) => s.object?.id ?? null))
    expect(value.center.name).toBe('Proxima Centauri')
    const point = await api('/api/v1/sky/nearby?ra=217.39&dec=-62.68&distance=1.3%20pc&radius=2%20pc&limit=20')
    const near = await callTool('stars_near', { ra: 217.39, dec: -62.68, distance: '1.3 pc', radius: '2 pc' })
    expect(near.value.stars.map((s: any) => s.id)).toEqual(point.body.data.map((s: any) => s.object?.id ?? null))
  })

  it('distance_between gives the route\'s distance', async () => {
    const rest = await api('/api/v1/objects/Sirius/distance/Procyon')
    const { value } = await callTool('distance_between', { from: 'Sirius', to: 'Procyon' })
    expect(value.distance.value).toBe(rest.body.data.distance.value)
    expect(value.distance.uncertainty).toBe(rest.body.data.distance.uncertainty.value)
  })

  it('cone_search finds what the routes find', async () => {
    const rest = await api('/api/v1/sky/cone?ra=83.8221&dec=-5.3911&radius=1%20arcmin&limit=20')
    const { value } = await callTool('cone_search', { ra: 83.8221, dec: -5.3911, radius: '1 arcmin' })
    expect(value.objects.map((o: any) => o.id)).toEqual(rest.body.data.map((o: any) => o.object.id))
    const around = await api('/api/v1/objects/Betelgeuse/cone?radius=5%20arcmin&limit=20')
    const objectCone = await callTool('cone_search', { identifier: 'Betelgeuse', radius: '5 arcmin' })
    expect(objectCone.value.objects.map((o: any) => o.id)).toEqual(around.body.data.map((o: any) => o.object.id))
  })

  it('cross_match matches what the route matches', async () => {
    const positions = [{ ra: 101.2871553, dec: -16.7161159 }, { ra: 269.452, dec: 4.6933, epoch: 2026 }]
    const rest = await postJson('/api/v1/sky/match', { positions, radius: '10 arcsec' })
    const { value } = await callTool('cross_match', { positions, radius: '10 arcsec' })
    expect(value.results.map((r: any) => [r.status, r.matches?.map((m: any) => m.id)]))
      .toEqual(rest.body.data.map((r: any) => [r.status, r.matches?.map((m: any) => m.object.id)]))
  })

  it('resolve_names resolves as the route does', async () => {
    const names = ['Vega', 'M 87', 'tau CMa', 'Betelguese']
    const rest = await postJson('/api/v1/objects/resolve', { identifiers: names })
    const { value } = await callTool('resolve_names', { names })
    expect(value.results.map((r: any) => [r.status, r.id])).toEqual(rest.body.data.map((r: any) => [r.status, r.object?.id]))
  })

  it('get_catalog_record gives the row as published', async () => {
    const rest = await api('/api/v1/catalogs/hipparcos/records/27989')
    const { value } = await callTool('get_catalog_record', { catalog: 'hipparcos', record: '27989' })
    expect(value.record).toEqual(rest.body.data)
  })
})
