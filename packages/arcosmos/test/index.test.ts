import * as sdk from '@arcosmos/sdk'
import { describe, expect, it } from 'vitest'
import * as plain from '../src/index.ts'
import manifest from '../package.json' with { type: 'json' }
import sdkManifest from '../../sdk/package.json' with { type: 'json' }

describe('arcosmos', () => {
  it('is @arcosmos/sdk, every export the same object', () => {
    expect(Object.keys(plain).sort()).toEqual(Object.keys(sdk).sort())
    for (const [name, value] of Object.entries(sdk)) {
      expect(plain[name as keyof typeof plain], name).toBe(value)
    }
  })

  it('is released at the same version as the SDK', () => {
    expect(manifest.version).toBe(sdkManifest.version)
  })
})
