// A release's versions (AGENTS.md, The npm packages, Releases): Changesets turns the pending
// changesets into the npm packages' versions and changelogs, then the Python SDK takes
// @arcosmos/sdk's version, in its pyproject.toml and uv.lock (sdk-versions.mjs). Commit what
// it changes to master, then run the Release workflow, which publishes to npm and then starts
// the Python SDK's release to PyPI.
//
//   pnpm version-packages
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PLAIN_VERSION, PYPROJECT, PYTHON_SDK, pyprojectVersion, readVersions, root, versionProblems,
  withPyprojectVersion,
} from './sdk-versions.mjs'

const run = (command, cwd = root) => execSync(command, { cwd, stdio: 'inherit' })

run('pnpm exec changeset version')

const [source] = readVersions()
if (!PLAIN_VERSION.test(source.version)) {
  console.error(`${source.where} is ${source.version}: the Python SDK takes only plain x.y.z versions,`
    + ' since PyPI writes a pre-release differently (0.2.0b1, not 0.2.0-beta.1).')
  process.exit(1)
}

const pyprojectPath = join(root, PYPROJECT)
const pyproject = readFileSync(pyprojectPath, 'utf8')
if (pyprojectVersion(pyproject) !== source.version) {
  writeFileSync(pyprojectPath, withPyprojectVersion(pyproject, source.version))
  console.log(`${PYPROJECT}: version ${source.version}`)
}
// Records the package's own new version in the lock, and changes nothing else it pins.
run('uv lock', join(root, PYTHON_SDK))

const problems = versionProblems()
if (problems.length) {
  console.error(`The API clients' versions still differ:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`\nThe API clients are at ${source.version}: @arcosmos/sdk and arcosmos on npm, arcosmos on PyPI.`)
