// Checks the rules between the npm packages (packages/*), which CI runs:
//
// - Imports point one way: arcosmos -> sdk -> astronomy -> erfa. Nothing imports from api/ or
//   frontend/, and a relative import stays inside its own package.
// - A package imports only what its package.json lists.
// - Every package runs in any JavaScript runtime (browsers, Workers, Node, Deno, Bun): no Node
//   built-ins in its src/.
// - erfa and astronomy need no key and no network: no network calls.
// - The API and the apps (api/, frontend/, monitor/) take their astronomy from the packages:
//   no constant, frame matrix or rounding rule of their own (ASTRONOMY_RULES below).
// - The API clients are one version: @arcosmos/sdk, arcosmos, and the Python SDK's
//   pyproject.toml and uv.lock (sdk-versions.mjs).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { versionProblems } from './sdk-versions.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(root, 'packages')

/** Which @arcosmos packages each may import. */
const ALLOWED = {
  '@arcosmos/erfa': [],
  '@arcosmos/astronomy': ['@arcosmos/erfa'],
  '@arcosmos/sdk': ['@arcosmos/astronomy', '@arcosmos/erfa'],
  // The SDK under its plain npm name, which only re-exports it.
  arcosmos: ['@arcosmos/sdk'],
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
            problems.push(`${where}: ${name} may not import ${dependency} (arcosmos -> sdk -> astronomy -> erfa)`)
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

// The API and the apps take their astronomy from the packages, so a value means the same in
// each: no constant, frame matrix or rounding rule of their own. Tests may spell out what they
// expect. Each exception names the file, the rule it may break, and why.
const ASTRONOMY_RULES = [
  { name: 'frame matrix', pattern: /0\.05487556|0\.87343709|0\.48383501|0\.49410942|0\.86766614/, use: 'frameRotation' },
  { name: 'au', pattern: /\b149_?597_?870/, use: 'ASTRONOMICAL_UNIT or unit("AU")' },
  { name: 'solar radius', pattern: /\b695_?700\b|\b6\.957e8\b/, use: 'NOMINAL_SOLAR_RADIUS or unit("R_sun")' },
  { name: 'earth radius', pattern: /\b6_?378\.1(?![0-9])/, use: 'NOMINAL_EARTH_RADIUS or unit("R_earth")' },
  { name: 'jupiter radius', pattern: /\b71_?492\b/, use: 'NOMINAL_JUPITER_RADIUS or unit("R_jup")' },
  { name: 'solar temperature', pattern: /\b5_?772\b/, use: 'NOMINAL_SOLAR_TEMPERATURE' },
  { name: 'solar luminosity', pattern: /\b3\.828e26\b/, use: 'NOMINAL_SOLAR_LUMINOSITY or unit("L_sun")' },
  { name: 'solar irradiance', pattern: /\b1_?361\b/, use: 'NOMINAL_SOLAR_IRRADIANCE or unit("S_earth")' },
  { name: 'distance unit', pattern: /3\.26156|0\.306601|206_?264\.8|3\.0856775|9\.4607/, use: 'unit("pc").to(unit("ly"))' },
  { name: 'rounding rule', pattern: /function roundTo(?:Uncertainty|Significant)\b/, use: 'roundToUncertainty, roundToSignificant' },
  { name: 'distance modulus', pattern: /5 \* Math\.log10\(/, use: 'distanceModulusPc or distanceModulus' },
]
const ASTRONOMY_EXCEPTIONS = [
  { file: 'api/src/v1/schemas.ts', rule: 'solar temperature', why: 'the derived field\'s description writes out the formula' },
  { file: 'frontend/src/components/apps/hr/scales.ts', rule: 'distance modulus', why: 'a radius line\'s magnitude, by the Stefan-Boltzmann law, not a distance' },
]
const APP_SOURCES = ['api/src', 'frontend/src', 'monitor/src']

function appFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return appFiles(path)
    return /\.(?:ts|tsx|mts|js|mjs)$/.test(name) && !/\.test\.tsx?$|\.d\.ts$/.test(name) ? [path] : []
  })
}

const used = new Set()
for (const dir of APP_SOURCES) {
  for (const file of appFiles(join(root, dir))) {
    const where = relative(root, file).split(sep).join('/')
    const text = readFileSync(file, 'utf8')
    for (const rule of ASTRONOMY_RULES) {
      const match = rule.pattern.exec(text)
      if (!match) continue
      const exception = ASTRONOMY_EXCEPTIONS.find((e) => e.file === where && e.rule === rule.name)
      if (exception) {
        used.add(exception)
        continue
      }
      const line = text.slice(0, match.index).split('\n').length
      problems.push(`${where}:${line}: its own ${rule.name} (${match[0]}); use @arcosmos/astronomy's ${rule.use}`)
    }
  }
}
for (const e of ASTRONOMY_EXCEPTIONS) {
  if (!used.has(e)) problems.push(`scripts/check-packages.mjs: the exception for ${e.file} (${e.rule}) is no longer needed`)
}

problems.push(...versionProblems())

if (problems.length) {
  console.error(`Package rules broken:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log('Package rules hold.')
