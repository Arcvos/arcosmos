// What a run of the Release workflow (.github/workflows/release.yml) has to do, as its job
// outputs. AGENTS.md (The npm packages, Releases) describes the process.
//
//   release=true    publish: this push changed a package's version, as merging the "Version
//                   Packages" pull request does, or the workflow was started by hand
//   changesets=true changesets are waiting, so that pull request is to be opened or updated
//
//   BEFORE=<commit> EVENT=push node scripts/release-plan.mjs
//
// Only the push that changes a version releases it, not every push while npm lacks it: a later
// push would publish that version with code the version doesn't cover. If a release fails, run
// its failed jobs again from the Actions tab, which builds the same commit.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './sdk-versions.mjs'

/** The published packages whose version isn't what it was, as `name: old -> new`. */
export function versionChanges(now, before) {
  return now
    .filter(({ manifest }) => !manifest.private)
    .map(({ dir, manifest }) => ({ name: manifest.name, was: before(dir)?.version ?? null, is: manifest.version }))
    .filter(({ was, is }) => was !== is)
    .map(({ name, was, is }) => `${name}: ${was ?? 'new'} -> ${is}`)
}

/** The changesets among .changeset's files. */
export const pendingChangesets = (files) => files.filter((f) => f.endsWith('.md') && f !== 'README.md')

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { EVENT = 'push', BEFORE = '', GITHUB_OUTPUT } = process.env
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

  let release = EVENT === 'workflow_dispatch'
  if (release) console.log('Started by hand: publishes whatever npm or PyPI lacks.')
  else {
    // Throws where the commit isn't there, so a forced push stops here and publishes nothing.
    git('cat-file', '-e', `${BEFORE}^{commit}`)
    const packages = readdirSync(join(root, 'packages'))
      .filter((dir) => existsSync(join(root, 'packages', dir, 'package.json')))
      .map((dir) => ({ dir, manifest: JSON.parse(readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8')) }))
    const existed = new Set(git('ls-tree', '-r', '--name-only', BEFORE, 'packages').split('\n'))
    const changes = versionChanges(packages, (dir) => {
      const path = `packages/${dir}/package.json`
      return existed.has(path) ? JSON.parse(git('show', `${BEFORE}:${path}`)) : null
    })
    release = changes.length > 0
    console.log(release ? `To release:\n  ${changes.join('\n  ')}` : 'No version changed: nothing to release.')
  }

  const waiting = pendingChangesets(readdirSync(join(root, '.changeset')))
  console.log(waiting.length ? `Changesets waiting: ${waiting.join(', ')}` : 'No changesets waiting.')
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `release=${release}\nchangesets=${waiting.length > 0}\n`)
}
