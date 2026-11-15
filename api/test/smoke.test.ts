import { afterAll, describe, expect, it } from 'vitest'
import { api, closeDatabase, database, describeWithDatabase } from './helpers.ts'

describe('worker', () => {
  it('serves the OpenAPI document without a database', async () => {
    const { status, body } = await api('/api/v1/openapi.json')
    expect(status).toBe(200)
    expect(body.openapi).toBe('3.1.0')
  })
})

describeWithDatabase('database', () => {
  afterAll(closeDatabase)

  it('answers an object lookup and a direct query', async () => {
    const { status, body } = await api('/api/v1/objects/Vega')
    expect(status).toBe(200)
    expect(body.data.canonical_name).toBe('Vega')
    const [{ n }] = await database()`select 1 as n`
    expect(n).toBe(1)
  })
})
