// Lists what a suite on the fixture database skipped, and why. A test that needs the full
// database says so (skipWithoutFullData in helpers.ts). Any other skip fails
// the run: on the fixture everything else is there to be tested.
import type { Reporter, TestModule } from 'vitest/node'
import { NEEDS_FULL_DATA } from './full-data.ts'

export default class SkipsReporter implements Reporter {
  onTestRunEnd(modules: ReadonlyArray<TestModule>): void {
    const declared: string[] = []
    const silent: string[] = []
    let ran = 0
    for (const module of modules) {
      for (const test of module.children.allTests()) {
        const result = test.result()
        if (result.state !== 'skipped') {
          ran++
          continue
        }
        const name = `${module.relativeModuleId} > ${test.fullName}`
        if (result.note?.startsWith(NEEDS_FULL_DATA)) declared.push(`${name}\n      ${result.note.slice(NEEDS_FULL_DATA.length)}`)
        else silent.push(name)
      }
    }
    console.log(`\nOn the fixture database: ${ran} tests ran.`)
    if (declared.length > 0) {
      console.log(`${declared.length} need more than the fixture holds, and weren't run:`)
      for (const line of declared) console.log(`  - ${line}`)
    }
    if (silent.length > 0) {
      console.error(`${silent.length} skipped without saying they need the full database, which fails this run:`)
      for (const line of silent) console.error(`  - ${line}`)
      process.exitCode = 1
    }
    if (ran === 0) {
      console.error('No test ran, which fails this run.')
      process.exitCode = 1
    }
  }
}
