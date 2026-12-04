// What the compiler says each method takes and returns. tsc checks these (pnpm typecheck);
// vitest only runs them, and nothing here sends a request.
import { type Quantity, q } from '@arcosmos/astronomy'
import { describe, expectTypeOf, it } from 'vitest'
import { Arcosmos, ArcosmosError, type Operations, type Paged, type Schemas } from '../src/index.ts'

const astro = new Arcosmos({ apiKey: 'arc_types', fetch: () => Promise.reject(new Error('No requests here')) })

describe('types', () => {
  it('returns each route\'s response', () => {
    expectTypeOf(astro.objects.get).returns.toEqualTypeOf<Promise<Schemas['ObjectResponse']>>()
    expectTypeOf(astro.objects.resolve).parameter(0).toEqualTypeOf<{ identifiers: string[] }>()
    expectTypeOf(astro.objects.resolve).returns.toEqualTypeOf<Promise<Schemas['ResolveResponse']>>()
    expectTypeOf(astro.sky.match).returns.toEqualTypeOf<Promise<Schemas['MatchResponse']>>()
    expectTypeOf(astro.stars.all).returns.toEqualTypeOf<Promise<Response>>()
  })

  it('pages the lists the API pages', () => {
    expectTypeOf(astro.objects.nearby).returns.toEqualTypeOf<Paged<Schemas['NearbyResponse']>>()
    expectTypeOf(astro.stars.search).returns.not.toBeNever()
    expectTypeOf(astro.stars.bright).returns.not.toBeNever()
    expectTypeOf(astro.exoplanets.search).returns.not.toBeNever()
    expectTypeOf(astro.sky.cone).returns.not.toBeNever()
    expectTypeOf(astro.sky.nearby).returns.not.toBeNever()
    expectTypeOf(astro.objects.members).returns.not.toBeNever()
    expectTypeOf(astro.objects.parents).returns.not.toBeNever()
    expectTypeOf(astro.objects.cone).returns.not.toBeNever()
    expectTypeOf(astro.catalogs.cone).returns.not.toBeNever()
    expectTypeOf<Awaited<ReturnType<typeof astro.stars.search>>>().toEqualTypeOf<Schemas['StarSearchResponse']>()
  })

  it('iterates a page\'s items', () => {
    type Star = Schemas['StarSearchResponse']['data'][number]
    type Iterated = ReturnType<ReturnType<typeof astro.stars.search>[typeof Symbol.asyncIterator]>
    expectTypeOf<Iterated>().toEqualTypeOf<AsyncGenerator<Star, void, undefined>>()
  })

  it('takes quantities as text with a unit, or as a Quantity of the right kind', () => {
    type Radius = Operations['listNearbyStars']['query']['radius']
    expectTypeOf<'10 ly'>().toExtend<Radius>()
    expectTypeOf<'3.5 pc'>().toExtend<Radius>()
    expectTypeOf<Quantity<'length'>>().toExtend<Radius>()
    expectTypeOf<'10'>().not.toExtend<Radius>()
    expectTypeOf<'10 km'>().not.toExtend<Radius>()
    expectTypeOf<Quantity<'angle'>>().not.toExtend<Radius>()
    expectTypeOf(q(1, 'kpc')).toExtend<Radius>()
  })

  it('narrows an error\'s details by its code', () => {
    const e: ArcosmosError = new ArcosmosError(401, 'api_key_required', 'No key', undefined)
    if (e.is('ambiguous_identifier')) expectTypeOf(e.details).toEqualTypeOf<{ candidates: Schemas['Candidate'][] }>()
    if (e.is('quota_exceeded')) expectTypeOf(e.details.resets_at).toBeString()
    expectTypeOf(e.code).toExtend<string>()
  })
})
