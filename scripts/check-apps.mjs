// Checks that every app shares one interface (AGENTS.md, Demo apps), which CI runs, so a new
// app can't skip it, nor an old one drift from it:
//
// - The frame: each page under /apps is a Viewport with the shared panel, or, for an app that
//   draws nothing, an AppShell. The list of apps (app-list.ts) and the pages are the same.
// - Buttons: each takes its look from a shared style (viewport/surface.ts, overlay.tsx), and so
//   does a link drawn as one. Sliders and checkboxes are the shared ones.
// - The glass behind a card or a label is the shared one.
//
// What it can't see, a review must: text sizes, and whether a picked star is a StarPick.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'frontend/src')
const appsDir = join(src, 'components/apps')
const routesDir = join(src, 'routes/apps')

/** Under components/apps, but not held to the rules below. */
const NOT_APPS = [
  // The shared interface itself.
  'viewport',
  // A lab's prototype, in the labs' frame (components/labs/shell), which has its own look.
  'scale',
]

/** The shared looks a button may take. A new one is added to surface.ts, then here. */
const BUTTON_STYLE =
  /\b(?:PLAIN_BUTTON|CHIP|ICON_BUTTON|ROUND_BUTTON|ROW_BUTTON|LINK_BUTTON|SEARCH_SUBMIT|SELECT)\b|\b(?:segment|toggle)\(/

/**
 * What may break a rule (`frame`, `button`, `control` or `glass`): the file, how many times,
 * and why. Adding one is a decision for whoever owns the design, not a way past the check.
 */
const EXCEPTIONS = [
  { file: 'frontend/src/components/apps/parts.tsx', rule: 'button', count: 1, why: 'Hint\'s ⓘ, which every app shares' },
  { file: 'frontend/src/components/apps/AppCards.tsx', rule: 'button', count: 1, why: 'the cards that link each app, on the site\'s own pages' },
  { file: 'frontend/src/components/apps/sizes/ZoomBar.tsx', rule: 'control', count: 1, why: 'a zoom with its buttons at either end, and no steps to name' },
  { file: 'frontend/src/components/apps/gaia/StageDialog.tsx', rule: 'glass', count: 1, why: 'the page dimmed behind a dialog, not a card' },
]

const where = (file) => relative(root, file).split(sep).join('/')

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return walk(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

const sources = new Map()
/** A file's code, its comments blanked out so that line numbers hold. */
function code(file) {
  if (!sources.has(file)) {
    const blank = (text) => text.replace(/[^\n]/g, ' ')
    sources.set(
      file,
      readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, blank)
        .replace(/^[ \t]*\/\/.*$/gm, blank),
    )
  }
  return sources.get(file)
}

/** The file an import names, if it is one of the apps' own. */
function imported(from, specifier) {
  const base = specifier.startsWith('#/')
    ? join(src, specifier.slice(2))
    : specifier.startsWith('.')
      ? resolve(dirname(from), specifier)
      : null
  if (!base?.startsWith(appsDir + sep)) return null
  return [base, `${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find(
    (path) => existsSync(path) && statSync(path).isFile(),
  )
}

/** An import or a re-export, or a lazy import. A type isn't drawn, so `import type` is left out. */
const IMPORT =
  /\b(?:import|export)\s+(?!type\b)[^'";]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g

/** A page and every file of the apps' it is made of, the shared interface left out. */
function madeOf(route) {
  const files = new Set([route])
  for (const file of files) {
    for (const [, named, lazy] of code(file).matchAll(IMPORT)) {
      const next = imported(file, named ?? lazy)
      if (next && !next.startsWith(join(appsDir, 'viewport') + sep)) files.add(next)
    }
  }
  return [...files]
}

/** The JSX opening tag that starts at `start`, whatever its props hold. */
function openingTag(text, start) {
  let depth = 0
  let quote = null
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
    } else if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0 && text[i - 1] !== '=') return text.slice(start, i + 1)
  }
  return text.slice(start)
}

/** A tag's className as written: its text, or the expression in its braces. */
function classNameOf(tag) {
  const at = /\bclassName=/.exec(tag)
  if (!at) return ''
  const from = at.index + at[0].length
  if (tag[from] !== '{') return /^"[^"]*"/.exec(tag.slice(from))?.[0] ?? ''
  let depth = 0
  for (let i = from; i < tag.length; i++) {
    if (tag[i] === '{') depth++
    else if (tag[i] === '}' && --depth === 0) return tag.slice(from + 1, i)
  }
  return tag.slice(from)
}

/** Whether a className takes a shared look, itself or by a constant of the file's. */
function isShared(className, text) {
  if (BUTTON_STYLE.test(className)) return true
  const name = /^\s*([A-Za-z_$][\w$]*)\s*$/.exec(className)?.[1]
  const constant = name && new RegExp(`\\bconst ${name.replaceAll('$', '\\$')}\\s*=([^;]*);`).exec(text)
  return Boolean(constant && BUTTON_STYLE.test(constant[1]))
}

/** A box of its own: a border, a fill or a height, at rest. A link with one is a button. */
const BOX = /(?:^|[\s"'`])(?:border(?:-(?!b\b|t\b|l\b|r\b|transparent)[^\s"'`]+)?|bg-(?!transparent)[^\s"'`]+|h-[\d[][^\s"'`]*|size-[\d[][^\s"'`]*)(?=[\s"'`]|$)/

/** The shared control for each kind of input. */
const CONTROLS = { range: 'Slider', checkbox: 'ToggleButton', radio: 'SEGMENTS and segment' }

const problems = []
const found = []
/** Notes a broken rule, at a place in the file where it has one. */
function report(file, rule, message, index) {
  const line = index === undefined ? '' : `:${code(file).slice(0, index).split('\n').length}`
  found.push({ file: where(file), rule, at: where(file) + line, message })
}

// The frame. The hub, /apps itself, isn't an app.
const pages = walk(routesDir).filter((file) => file.endsWith('.tsx') && file !== join(routesDir, 'index.tsx'))
for (const page of pages) {
  const files = madeOf(page)
  const has = (pattern) => files.some((file) => pattern.test(code(file)))
  const framed = has(/<Viewport[\s>]/)
  if (framed && !has(/<(?:ViewportPanel|Interface)[\s>]/)) {
    report(page, 'frame', `its Viewport has no shared panel; give it a ViewportPanel (viewport/ViewportPanel.tsx)`)
  } else if (!framed && has(/<canvas[\s>]/)) {
    report(page, 'frame', `it draws outside the shared frame; put the drawing in a Viewport with a ViewportPanel (viewport/)`)
  } else if (!framed && !has(/<AppShell[\s>]/)) {
    report(page, 'frame', `it has no shared frame; an app that draws is a Viewport with a ViewportPanel (viewport/), any other an AppShell (AppLayout.tsx)`)
  }
}

// The list every menu reads, and the pages.
const route = (page) => `/apps/${relative(routesDir, page).split(sep).join('/').replace(/(?:\/index)?\.tsx$/, '')}`
const listed = [...code(join(appsDir, 'app-list.ts')).matchAll(/\bto: "(\/apps\/[^"]+)"/g)].map(([, to]) => to)
for (const to of listed) {
  if (!pages.some((page) => route(page) === to)) problems.push(`frontend/src/components/apps/app-list.ts: ${to} has no page under frontend/src/routes/apps`)
}
for (const page of pages) {
  if (!listed.includes(route(page))) problems.push(`${where(page)}: ${route(page)} isn't in components/apps/app-list.ts, so no menu links it`)
}

// The buttons, controls and glass, in everything the apps are made of.
const held = walk(appsDir).filter((file) => !NOT_APPS.includes(relative(appsDir, file).split(sep)[0]))
for (const file of [...held, ...walk(routesDir)]) {
  const text = code(file)
  for (const match of text.matchAll(/<(button|select|Button|InputGroupButton|a|[A-Z]\w*Link|Link|PageAnchor|label|summary)(?=[\s>])/g)) {
    const [, element] = match
    const className = classNameOf(openingTag(text, match.index))
    if (isShared(className, text)) continue
    let use
    if (element === 'select') use = "a <select> with a look of its own; give it viewport/overlay.tsx's SELECT"
    else if (/^(?:button|Button|InputGroupButton)$/.test(element)) {
      const own = element === 'button' ? 'a <button> with a look of its own; give it' : `a <${element}>, with shadcn's look; make it a <button> with`
      use = `${own} one of viewport/surface.ts's (PLAIN_BUTTON, CHIP, ICON_BUTTON, ROUND_BUTTON, ROW_BUTTON, LINK_BUTTON) or overlay.tsx's segment or toggle, or a Tile`
    } else if (BOX.test(className)) {
      use = `a <${element}> drawn as a button of its own; give it one of viewport/surface.ts's looks (PLAIN_BUTTON, CHIP), or a Tile`
    }
    if (use) report(file, 'button', use, match.index)
  }
  for (const match of text.matchAll(/<input(?=[\s>])/g)) {
    const type = /\btype="(range|checkbox|radio)"/.exec(openingTag(text, match.index))?.[1]
    if (type) report(file, 'control', `its own ${type} input; use viewport/overlay.tsx's ${CONTROLS[type]}`, match.index)
  }
  for (const match of text.matchAll(/\bbackdrop-blur|rgb\((?:10_11_16|16_17_23)/g)) {
    report(file, 'glass', "glass of its own; use viewport/surface.ts's GLASS, or LABEL_GLASS for a label on the visual", match.index)
  }
}

for (const { file, rule, at, message } of found) {
  const exception = EXCEPTIONS.find((e) => e.file === file && e.rule === rule)
  const total = found.filter((f) => f.file === file && f.rule === rule).length
  if (!exception || total > exception.count) problems.push(`${at}: ${message}`)
}
for (const e of EXCEPTIONS) {
  const total = found.filter((f) => f.file === e.file && f.rule === e.rule).length
  if (total < e.count) problems.push(`scripts/check-apps.mjs: the exception for ${e.file} (${e.rule}) allows ${e.count}, but it needs ${total}`)
}

if (problems.length) {
  console.error(`The apps' shared interface is broken (AGENTS.md, Demo apps):\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`All ${pages.length} apps share one interface.`)
