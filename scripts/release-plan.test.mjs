import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pendingChangesets, versionChanges } from './release-plan.mjs'

const pkg = (dir, version, more = {}) => ({ dir, manifest: { name: `@arcosmos/${dir}`, version, ...more } })
const before = (versions) => (dir) => (versions[dir] ? { version: versions[dir] } : null)

test('a push that changes no version releases nothing', () => {
  assert.deepEqual(versionChanges([pkg('sdk', '0.3.0'), pkg('erfa', '0.1.0')], before({ sdk: '0.3.0', erfa: '0.1.0' })), [])
})

test('a changed version is released, and a package that is new', () => {
  assert.deepEqual(
    versionChanges([pkg('sdk', '0.4.0'), pkg('erfa', '0.1.0'), pkg('new', '0.1.0')], before({ sdk: '0.3.0', erfa: '0.1.0' })),
    ['@arcosmos/sdk: 0.3.0 -> 0.4.0', '@arcosmos/new: new -> 0.1.0'],
  )
})

test('a private package is never released', () => {
  assert.deepEqual(versionChanges([pkg('tools', '2.0.0', { private: true })], before({ tools: '1.0.0' })), [])
})

test("the folder's README and settings are no changesets", () => {
  assert.deepEqual(pendingChangesets(['README.md', 'config.json', 'brave-stars.md']), ['brave-stars.md'])
})
