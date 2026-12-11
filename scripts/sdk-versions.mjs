// The API clients release as one version (decided by the user on 2026-12-11): @arcosmos/sdk and
// arcosmos on npm, and arcosmos on PyPI, so a version means the same methods in both languages.
// Changesets sets the npm packages' version (they are `fixed` together in .changeset/config.json),
// and `pnpm version-packages` (version-packages.mjs) copies it into the Python SDK's
// pyproject.toml and uv.lock. This module reads all four and says where they differ.
// check-packages.mjs runs the check in CI, and both release workflows run it before publishing.
//
//   node scripts/sdk-versions.mjs   prints the versions, and exits 1 if they differ
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const PYTHON_SDK = 'packages/python-sdk'
export const PYPROJECT = `${PYTHON_SDK}/pyproject.toml`
export const UV_LOCK = `${PYTHON_SDK}/uv.lock`
/** The npm packages of the API client. The first one's version is the one the others take. */
export const NPM_CLIENTS = ['packages/sdk', 'packages/arcosmos']

/**
 * A version npm and PyPI write alike. Pre-releases aren't: npm's 0.2.0-beta.1 is PyPI's
 * 0.2.0b1, so they're refused until one is needed.
 */
export const PLAIN_VERSION = /^\d+\.\d+\.\d+$/

/** Calls `visit` with each line of a TOML file and the [table] it's in. */
function eachLine(text, visit) {
  let table = null
  return text.split('\n').map((line, index) => {
    const header = /^\s*\[\[?([^[\]]+)\]\]?\s*$/.exec(line.replace(/\r$/, ''))
    if (header) table = header[1].trim()
    return header ? line : visit(line, table, index)
  })
}

const VERSION_LINE = /^version\s*=\s*"([^"]*)"\s*$/

/** The `version = "…"` of pyproject.toml's [project] table, or null. */
export function pyprojectVersion(text) {
  let found = null
  eachLine(text, (line, table) => {
    const match = VERSION_LINE.exec(line.replace(/\r$/, ''))
    if (match && table === 'project' && found === null) found = match[1]
    return line
  })
  return found
}

/** pyproject.toml with its [project] version set to `version`, every other byte kept. */
export function withPyprojectVersion(text, version) {
  let done = false
  const lines = eachLine(text, (line, table) => {
    if (done || table !== 'project' || !VERSION_LINE.test(line.replace(/\r$/, ''))) return line
    done = true
    return line.replace(/"[^"]*"/, `"${version}"`)
  })
  if (!done) throw new Error(`${PYPROJECT} has no version line in its [project] table`)
  return lines.join('\n')
}

/** The version uv.lock records for the arcosmos package itself, or null. */
export function lockVersion(text) {
  return /^\[\[package\]\]\r?\nname = "arcosmos"\r?\nversion = "([^"]*)"/m.exec(text)?.[1] ?? null
}

const read = (path) => readFileSync(join(root, path), 'utf8')

/** Where each copy of the version is, and what it says. The first is the source. */
export function readVersions() {
  return [
    ...NPM_CLIENTS.map((dir) => {
      const manifest = JSON.parse(read(`${dir}/package.json`))
      return { where: `${manifest.name} (${dir}/package.json)`, version: manifest.version ?? null }
    }),
    { where: `the Python SDK (${PYPROJECT})`, version: pyprojectVersion(read(PYPROJECT)) },
    { where: `the Python SDK's lock (${UV_LOCK})`, version: lockVersion(read(UV_LOCK)) },
  ]
}

/** What's wrong with the versions, as lines for a report; empty when they agree. */
export function versionProblems(versions = readVersions()) {
  const [source, ...copies] = versions
  const problems = versions.filter((v) => !v.version).map((v) => `${v.where}: no version found`)
  if (problems.length) return problems
  if (!PLAIN_VERSION.test(source.version)) {
    problems.push(`${source.where} is ${source.version}: only plain x.y.z versions, which npm and PyPI write alike`)
  }
  for (const copy of copies) {
    if (copy.version !== source.version) {
      problems.push(`${copy.where} is ${copy.version}, not ${source.version} as ${source.where}: run pnpm version-packages`)
    }
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const versions = readVersions()
  for (const { where, version } of versions) console.log(`${version}  ${where}`)
  const problems = versionProblems(versions)
  if (problems.length) {
    console.error(`\nThe API clients' versions differ:\n${problems.map((p) => `  ${p}`).join('\n')}`)
    process.exit(1)
  }
  console.log(`\nThe API clients are one version, ${versions[0].version}.`)
}
