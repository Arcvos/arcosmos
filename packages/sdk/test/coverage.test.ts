// Every operation the API documents is a method, except those only the website may call, and a
// method returns pages exactly where the API pages.
import { describe, expect, it, vi } from 'vitest'
import { OPERATIONS, type OperationId, Paged } from '../src/index.ts'
import { fakeClient, page } from './fake.ts'

/** Operations that need a signed-in person on the website (its key and session), not a key. */
const WEBSITE_ONLY: OperationId[] = ['createApiKey', 'listApiKeys']

describe('the resources', () => {
  it('reach every operation once, paged as the API pages', async () => {
    const { astro } = fakeClient([])
    const reached = new Map<string, { method: string; paged: boolean }>()
    const request = vi.spyOn(astro, 'request').mockImplementation(async () => page([], null) as never)
    const dummy = { radius: '1 arcsec', positions: [] }

    for (const [namespace, group] of Object.entries(astro)) {
      if (typeof group !== 'object' || group === null) continue
      for (const [name, method] of Object.entries(group as Record<string, (...args: unknown[]) => unknown>)) {
        request.mockClear()
        const result = method(dummy, dummy, dummy)
        await result
        expect(request, `${namespace}.${name}`).toHaveBeenCalledTimes(1)
        const op = request.mock.calls[0]![0]
        expect(reached.has(op), `${op} is reached twice`).toBe(false)
        reached.set(op, { method: `${namespace}.${name}`, paged: result instanceof Paged })
      }
    }

    const documented = Object.keys(OPERATIONS).filter((op) => !WEBSITE_ONLY.includes(op as OperationId)).sort()
    expect([...reached.keys()].sort()).toEqual(documented)
    for (const [op, { method, paged }] of reached) {
      expect(paged, `${method} (${op})`).toBe(OPERATIONS[op as OperationId].paged)
    }
  })
})
