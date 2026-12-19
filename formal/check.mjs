// Checks the models in models/ with TLA-ts (formal/README.md):
//
//   pnpm check:models                 every model, then each with its protections off
//   pnpm check:models map resolver    those whose name contains one of the words
//   pnpm check:models connection --trace   and prints each control's steps to its failure
//
// A model passes when every property in it holds in every state it can reach. Its comments
// say what else is checked, so a model can't pass for the wrong reason:
//
//   // @models <file> <name>...          the code it describes. Each name must still be in the
//                                        file, so renaming or removing one fails here.
//   // @control A=false B=3 breaks prop   with these constants, `prop` must fail: the rule
//                                        catches the bug, and the protection is what stops it.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = dirname(here)
const modelsDir = join(here, 'models')
/** Beside models/, so a control's relative imports still lead to the same files. */
const controlsDir = join(here, '.controls')

const args = process.argv.slice(2)
const trace = args.includes('--trace')
const words = args.filter((a) => !a.startsWith('--'))
const unknown = args.filter((a) => a.startsWith('--') && a !== '--trace')
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(' ')}. The only option is --trace.`)
  process.exit(2)
}

const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const tags = (source, tag) => [...source.matchAll(new RegExp(`^// @${tag}\\b(.*)$`, 'gm'))].map((m) => m[1].trim())

/** What's wrong with a model's @models lines: a file that's gone, or a name that isn't in it. */
function missing(source) {
  const problems = []
  const lines = tags(source, 'models')
  if (!lines.length) problems.push('it has no @models line saying which code it describes')
  for (const line of lines) {
    const [file, ...names] = line.split(/\s+/)
    if (!existsSync(join(root, file))) {
      problems.push(`${file} is gone`)
      continue
    }
    const code = readFileSync(join(root, file), 'utf8')
    for (const name of names) {
      if (!new RegExp(`(?<![\\w$])${escaped(name)}(?![\\w$])`).test(code)) problems.push(`${file} has no ${name}`)
    }
  }
  return problems
}

/** A control's source: the model with the constants its line names set as the line says. */
function withConstants(source, line) {
  const match = /^((?:\w+=\S+\s+)+)breaks (\w+)$/.exec(line)
  if (!match) throw new Error(`can't read "@control ${line}"`)
  const sets = match[1].trim().split(/\s+/)
  let changed = source
  for (const set of sets) {
    const [name, value] = set.split('=')
    const constant = new RegExp(`^const ${escaped(name)} = [^;]+;`, 'm')
    if (!constant.test(changed)) throw new Error(`"@control ${line}": no constant ${name}`)
    changed = changed.replace(constant, `const ${name} = ${value};`)
  }
  if (!new RegExp(`export function ${match[2]}\\(`).test(source)) throw new Error(`"@control ${line}": no property ${match[2]}`)
  return { source: changed, label: sets.join(' '), breaks: match[2] }
}

const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('tla/package.json')), 'dist/cli.js')
const preload = process.platform === 'win32' ? ['--import', new URL('./windows/posix-paths.mjs', import.meta.url).href] : []

/**
 * Runs TLA-ts on a file: its exit code and what it printed. With one worker, since with more
 * it counts a class instance's state once for each worker that reaches it.
 */
function tla(dir, file) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=4096', ...preload, cli, file, '-noTE', '-workers', '1'], { cwd: dir })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

const steps = (output) => {
  const from = output.indexOf('Error:')
  return (from < 0 ? output : output.slice(from)).trim().replace(/^/gm, '      ')
}
const states = (output) => /([\d,]+) distinct states found, 0 states left/.exec(output)?.[1]

const models = readdirSync(modelsDir).filter((f) => f.endsWith('.tla.ts')).map((f) => f.slice(0, -'.tla.ts'.length))
const chosen = words.length ? models.filter((m) => words.some((w) => m.includes(w))) : models
if (!chosen.length) {
  console.error(`No model's name contains ${words.join(' or ')}. The models: ${models.join(', ')}.`)
  process.exit(2)
}

rmSync(controlsDir, { recursive: true, force: true })
mkdirSync(controlsDir)

/** Each model's lines of the report, filled in as its runs end. */
const reports = []
const jobs = []
let failures = 0
for (const name of chosen) {
  const source = readFileSync(join(modelsDir, `${name}.tla.ts`), 'utf8').replaceAll('\r\n', '\n')
  const report = { name, lines: [] }
  reports.push(report)
  for (const problem of missing(source)) {
    failures++
    report.lines.push(`  FAILED: ${problem}. Does the model still describe the code?`)
  }
  const main = report.lines.push('') - 1
  jobs.push(async () => {
    const { code, output } = await tla(modelsDir, `${name}.tla.ts`)
    // An exported function the checker can't call, or calls only with the arguments the model
    // itself uses, is left out or cut short, and the pass would say nothing of it.
    const uncalled = /^tla-ts (?:calls no|calls .* only on|checks \d+ of|can't check) .*$/m.exec(output)?.[0]
    const count = states(output)
    if (code === 0 && !uncalled && count) report.lines[main] = `  holds in all ${count} states`
    else {
      failures++
      report.lines[main] = `  FAILED${uncalled ? `: ${uncalled.trim()}` : ` (exit ${code})`}\n${steps(output)}`
    }
  })
  tags(source, 'control').forEach((line, i) => {
    const at = report.lines.push('') - 1
    jobs.push(async () => {
      let control
      try {
        control = withConstants(source, line)
      } catch (error) {
        failures++
        report.lines[at] = `  FAILED: ${error.message}`
        return
      }
      const file = `${name}.${i + 1}.tla.ts`
      writeFileSync(join(controlsDir, file), control.source)
      const { code, output } = await tla(controlsDir, file)
      // 12 is a broken invariant, 13 a broken liveness property.
      const broke = (code === 12 || code === 13) && new RegExp(`(Invariant|Temporal propert).*\\b${control.breaks}\\b.* violated`).test(output)
      if (broke) report.lines[at] = `  with ${control.label}, ${control.breaks} fails, as it should${trace ? `\n${steps(output)}` : ''}`
      else {
        failures++
        report.lines[at] = `  FAILED: with ${control.label}, ${control.breaks} should fail, and doesn't (exit ${code})\n${steps(output)}`
      }
    })
  })
}

const queue = [...jobs]
const workers = Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)))
await Promise.all(Array.from({ length: workers }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) await job()
}))
rmSync(controlsDir, { recursive: true, force: true })

for (const { name, lines } of reports) console.log([name, ...lines].join('\n'))
if (failures) {
  console.error(`\n${failures} of these failed.`)
  process.exit(1)
}
console.log(`\n${reports.length} ${reports.length === 1 ? 'model holds' : 'models hold'}, and every control fails as it should.`)
