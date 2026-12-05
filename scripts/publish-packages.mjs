// Publishes the npm packages (packages/*) whose version npm doesn't have yet, each after the
// packages it depends on. The release workflow (.github/workflows/release.yml) runs it with npm's
// trusted publishing; AGENTS.md (The npm packages) gives the steps of a release.
//
//   node scripts/publish-packages.mjs            builds, packs and publishes what's new
//   node scripts/publish-packages.mjs --dry-run  the same, but npm only reports what it would send
//
// pnpm packs each package, which writes its workspace: ranges as real versions and applies its
// publishConfig. npm then publishes the tarball: npm's trusted publishing is documented for the
// npm CLI only. Publishing again is harmless: a version npm already has is skipped.
import { execSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dryRun = process.argv.includes('--dry-run')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(root, 'packages')

/** The packages that npm gets: every packages/* with a package.json not marked private. */
const packages = readdirSync(packagesDir).flatMap((dir) => {
  try {
    const manifest = JSON.parse(readFileSync(join(packagesDir, dir, 'package.json'), 'utf8'))
    return manifest.private ? [] : [{ dir: join(packagesDir, dir), manifest }]
  } catch {
    return []
  }
})

/** Each package after the ones it depends on, so an installer never meets a missing version. */
function inOrder(list) {
  const byName = new Map(list.map((p) => [p.manifest.name, p]))
  const done = new Set()
  const ordered = []
  const visit = (p, path = []) => {
    if (done.has(p.manifest.name)) return
    if (path.includes(p.manifest.name)) throw new Error(`a cycle: ${[...path, p.manifest.name].join(' -> ')}`)
    for (const name of Object.keys(p.manifest.dependencies ?? {})) {
      const dependency = byName.get(name)
      if (dependency) visit(dependency, [...path, p.manifest.name])
    }
    done.add(p.manifest.name)
    ordered.push(p)
  }
  for (const p of list) visit(p)
  return ordered
}

const run = (command, options = {}) => execSync(command, { cwd: root, stdio: 'inherit', ...options })

/** Whether npm already has this version. Any answer but "not found" stops the release. */
function published(name, version) {
  try {
    execSync(`npm view ${name}@${version} version`, { cwd: root, stdio: 'pipe' })
    return true
  } catch (error) {
    const said = `${error.stdout ?? ''}${error.stderr ?? ''}`
    if (said.includes('E404')) return false
    throw new Error(`couldn't ask npm about ${name}@${version}:\n${said}`)
  }
}

const pending = inOrder(packages).filter(({ manifest }) => {
  const have = published(manifest.name, manifest.version)
  console.log(`${manifest.name}@${manifest.version}: ${have ? 'on npm already' : 'to publish'}`)
  return !have
})
if (pending.length === 0) {
  console.log('Nothing to publish.')
  process.exit(0)
}

run('pnpm --filter "./packages/**" build')
for (const { dir, manifest } of pending) {
  const out = mkdtempSync(join(tmpdir(), 'arcosmos-pack-'))
  try {
    run(`pnpm pack --pack-destination ${JSON.stringify(out)}`, { cwd: dir, stdio: 'pipe' })
    const [tarball] = readdirSync(out).filter((name) => name.endsWith('.tgz'))
    if (!tarball) throw new Error(`pnpm pack wrote no tarball for ${manifest.name}`)
    console.log(`\n${dryRun ? 'Would publish' : 'Publishing'} ${manifest.name}@${manifest.version}`)
    run(`npm publish ${JSON.stringify(join(out, tarball))} --access public${dryRun ? ' --dry-run' : ''}`)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}
