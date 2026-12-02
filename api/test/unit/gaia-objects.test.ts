// Gaia sources as objects without a stored row (gaia-objects.ts): the computed id, the
// designation, and the row's values as published. And the tile reader's lookup by source
// id, against a tiny build of real rows.
import { describe, expect, it } from 'vitest'
import { GaiaCatalog } from '../../src/gaia/catalog.ts'
import {
  gaiaDesignationId, gaiaMeasurements, gaiaObjectId, gaiaPosition, gaiaSourceOfObjectId, published,
} from '../../src/v1/gaia-objects.ts'
import { FIXTURE_PREFIX, PROXIMA_SOURCE, UNNAMED_SOURCE, fixtureStore } from '../gaia-fixture.ts'

describe('the id computed for a Gaia source', () => {
  it('is a version-8 UUID that gives the source id back', () => {
    for (const sourceId of [0n, 1n, PROXIMA_SOURCE, UNNAMED_SOURCE, 4611686018427387904n, 2n ** 63n - 1n]) {
      const id = gaiaObjectId(sourceId)
      expect(id).toMatch(/^67616961-0003-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(gaiaSourceOfObjectId(id)).toBe(sourceId)
      expect(gaiaSourceOfObjectId(id.toUpperCase())).toBe(sourceId)
    }
    expect(gaiaObjectId(UNNAMED_SOURCE)).toBe('67616961-0003-8001-88f0-fc39022e4780')
  })

  it('differs for every source, and is no stored object\'s kind of id', () => {
    expect(gaiaObjectId(UNNAMED_SOURCE)).not.toBe(gaiaObjectId(UNNAMED_SOURCE + 1n))
    // Stored objects have random ids, version 4.
    expect(gaiaSourceOfObjectId('5f8e1019-8e42-4940-ab91-f22a66261b5f')).toBeNull()
    // Another release's marker, the wrong version, the wrong variant.
    expect(gaiaSourceOfObjectId('67616961-0004-8001-88f0-fc39022e4780')).toBeNull()
    expect(gaiaSourceOfObjectId('67616961-0003-4001-88f0-fc39022e4780')).toBeNull()
    expect(gaiaSourceOfObjectId('67616961-0003-8001-48f0-fc39022e4780')).toBeNull()
    expect(() => gaiaObjectId(-1n)).toThrow(RangeError)
    expect(() => gaiaObjectId(2n ** 63n)).toThrow(RangeError)
  })
})

describe('a Gaia DR3 designation', () => {
  it('names its source id, whatever the case and spacing', () => {
    expect(gaiaDesignationId('Gaia DR3 5853498713190525696')).toBe(PROXIMA_SOURCE)
    expect(gaiaDesignationId('  gaia dr3   5853498713190525696 ')).toBe(PROXIMA_SOURCE)
    expect(gaiaDesignationId('GaiaDR3 5853498713190525696')).toBe(PROXIMA_SOURCE)
  })

  it('is no other release\'s, and no other catalog\'s', () => {
    // DR2's source ids are another list: the same number can name another source.
    expect(gaiaDesignationId('Gaia DR2 5853498713190525696')).toBeNull()
    expect(gaiaDesignationId('Gaia EDR3 5853498713190525696')).toBeNull()
    expect(gaiaDesignationId('HIP 70890')).toBeNull()
    expect(gaiaDesignationId('Gaia DR3 99999999999999999999')).toBeNull()
    expect(gaiaDesignationId('Gaia DR3 9223372036854775808')).toBeNull()
  })
})

describe('a value as Gaia publishes it', () => {
  it('writes a single-precision value without the digits a float64 adds', () => {
    expect(published(8.984748840332031)).toBe(8.984749)
    expect(published(Math.fround(0.0499))).toBe(0.0499)
    expect(Math.fround(published(Math.fround(1527.8928)))).toBe(Math.fround(1527.8928))
  })

  it('leaves a double as it is', () => {
    expect(published(217.39232147200883)).toBe(217.39232147200883)
    expect(published(768.0665391873573)).toBe(768.0665391873573)
    expect(published(0.5)).toBe(0.5)
  })
})

describe('the tile reader, by source id', () => {
  it('finds a source and returns its row', async () => {
    const store = fixtureStore()
    const catalog = await GaiaCatalog.open(store, FIXTURE_PREFIX)
    const { row, stats } = await catalog.bySourceId(PROXIMA_SOURCE)
    expect(row).toMatchObject({ source_id: String(PROXIMA_SOURCE), ra: 217.39232147200883, parallax: 768.0665391873573 })
    // Only the row groups that can hold the source's pixel: here groups are 8 rows, so a
    // pixel can span two. Then the footer, each such group's ids, and the one whole group.
    expect(stats.rowGroupsRead).toBeLessThanOrEqual(2)
    expect(stats.rowGroupsRead).toBeLessThan(stats.rowGroupsInTiles)
    expect(store.reads).toHaveLength(1 + stats.rowGroupsRead + 1)
  })

  it('reads only the ids of the row group to learn a source isn\'t there', async () => {
    const store = fixtureStore()
    const catalog = await GaiaCatalog.open(store, FIXTURE_PREFIX)
    const found = await catalog.bySourceId(UNNAMED_SOURCE)
    const whole = store.reads.at(-1)!.bytes
    store.reads.length = 0
    const { row } = await catalog.bySourceId(UNNAMED_SOURCE + 1n)
    expect(found.row).not.toBeNull()
    expect(row).toBeNull()
    expect(store.reads.length).toBeGreaterThan(0)
    for (const read of store.reads) expect(read.bytes).toBeLessThan(whole / 4)
  })

  it('locates a source from the ids alone, then reads its row from there', async () => {
    const store = fixtureStore()
    const catalog = await GaiaCatalog.open(store, FIXTURE_PREFIX)
    const whole = await catalog.bySourceId(PROXIMA_SOURCE)
    const groupBytes = store.reads.at(-1)!.bytes
    store.reads.length = 0

    const location = await catalog.locate(PROXIMA_SOURCE)
    expect(location).not.toBeNull()
    // The footer is cached; only ids were read.
    expect(store.reads.length).toBeGreaterThan(0)
    for (const read of store.reads) expect(read.bytes).toBeLessThan(groupBytes / 4)
    store.reads.length = 0

    expect(await catalog.rowAt(location!)).toEqual(whole.row)
    expect(store.reads).toEqual([{ key: expect.any(String), bytes: groupBytes }])
    expect(await catalog.locate(UNNAMED_SOURCE + 1n)).toBeNull()
  })

  it('gives the row\'s position and measurements as published, with their errors', async () => {
    const catalog = await GaiaCatalog.open(fixtureStore(), FIXTURE_PREFIX)
    const row = (await catalog.bySourceId(PROXIMA_SOURCE)).row!
    const source = { catalog: 'gaia-dr3', release: 'dr3-test', record: String(PROXIMA_SOURCE) }
    const byQuantity = new Map(gaiaMeasurements(row, source).map((m) => [m.quantity, m]))
    expect(byQuantity.get('parallax')).toMatchObject({
      value: 768.0665391873573, unit: 'mas', uncertainty: { kind: 'symmetric', value: 0.049872905 }, source,
    })
    expect(byQuantity.get('proper_motion_ra')!.value).toBe(-3781.741008265163)
    expect(byQuantity.get('magnitude_gaia_g')).toMatchObject({ value: 8.984749, unit: 'mag', uncertainty: null })
    expect(byQuantity.get('radial_velocity')!.uncertainty).toEqual({ kind: 'symmetric', value: 0.21612652 })

    const position = gaiaPosition(row, { catalog: 'gaia-dr3', release: 'dr3-test' })!
    expect(position).toMatchObject({ ra: 217.39232147200883, dec: -62.67607511676666, frame: 'ICRS', epoch: 2016 })
    const ellipse = position.uncertainty!
    // The ellipse holds the same variance as the two errors, and lies between them.
    const [sigmaRa, sigmaDec] = [0.023999203, 0.03443618]
    expect(ellipse.major! ** 2 + ellipse.minor! ** 2).toBeCloseTo(sigmaRa ** 2 + sigmaDec ** 2, 12)
    expect(ellipse.major!).toBeGreaterThanOrEqual(sigmaDec)
    expect(ellipse.minor!).toBeLessThanOrEqual(sigmaRa)
    expect(ellipse.angle_deg).toBeGreaterThanOrEqual(0)
    expect(ellipse.angle_deg).toBeLessThan(180)
  })
})
