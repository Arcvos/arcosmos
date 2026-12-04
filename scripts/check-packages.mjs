// Checks the rules between the npm packages (packages/*), which CI runs:
//
// - Imports point one way: sdk -> astronomy -> erfa. Nothing imports from api/ or frontend/,
//   and a relative import stays inside its own package.
// - A package imports only what its package.json lists.
// - Every package runs in any JavaScript runtime (browsers, Workers, Node, Deno, Bun): no Node
//   built-ins in its src/.
// - erfa and astronomy need no key and no network: no network calls.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(root, 'packages')

/** Which @arcosmos packages each may import. */
const ALLOWED = {
  '@arcosmos/erfa': [],
  '@arcosmos/astronomy': ['@arcosmos/erfa'],
  '@arcosmos/sdk': ['@arcosmos/astronomy', '@arcosmos/erfa'],
}
/** The packages that must also run offline. */
const OFFLINE = new Set(['@arcosmos/erfa', '@arcosmos/astronomy'])
const NETWORK = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/

const SPECIFIERS = [
  /\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /^\s*import\s*['"]([^'"]+)['"]/gm,
]

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(?:ts|mts|js|mjs)$/.test(name) && !name.endsWith('.d.ts') ? [path] : []
  })
}

/** The package a bare specifier names: "@scope/name" or "name". */
function packageOf(specifier) {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

const problems = []
for (const dir of readdirSync(packagesDir)) {
  const packageDir = join(packagesDir, dir)
  const manifestPath = join(packageDir, 'package.json')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    continue
  }
  const name = manifest.name
  if (!(name in ALLOWED)) {
    problems.push(`${relative(root, manifestPath)}: ${name} isn't in ALLOWED in scripts/check-packages.mjs`)
    continue
  }
  const listed = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {})])
  const srcDir = join(packageDir, 'src')
  for (const file of sourceFiles(srcDir)) {
    const text = readFileSync(file, 'utf8')
    const where = relative(root, file).split(sep).join('/')
    for (const pattern of SPECIFIERS) {
      for (const [, specifier] of text.matchAll(pattern)) {
        if (specifier.startsWith('.')) {
          const target = resolve(dirname(file), specifier)
          if (!target.startsWith(srcDir + sep)) problems.push(`${where}: "${specifier}" leaves ${name}'s src/`)
        } else if (specifier.startsWith('node:')) {
          problems.push(`${where}: ${name} must run anywhere, so no "${specifier}"`)
        } else {
          const dependency = packageOf(specifier)
          if (dependency.startsWith('@arcosmos/') && !ALLOWED[name].includes(dependency)) {
            problems.push(`${where}: ${name} may not import ${dependency} (sdk -> astronomy -> erfa)`)
          } else if (!listed.has(dependency)) {
            problems.push(`${where}: imports ${dependency}, which ${name}'s package.json doesn't list`)
          }
        }
      }
    }
    if (OFFLINE.has(name)) {
      const match = NETWORK.exec(text)
      if (match) problems.push(`${where}: ${name} needs no network, but uses ${match[0].trim()}`)
    }
  }
}

if (problems.length) {
  console.error(`Package rules broken:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log('Package rules hold.')
