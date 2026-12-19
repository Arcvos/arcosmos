// Checks that every page is made of the one design system (frontend/DESIGN.md), which CI runs, so
// a new page can't skip it, nor an old one drift from it:
//
// - The layout: each page is one of the shared ones (LAYOUTS). An app that draws is a Viewport
//   with the shared panel, and the list of apps (app-list.ts) and the apps' pages are the same.
// - Cards: each is a <Card>, so its corners, its space and its title are the shared ones.
// - Buttons: each is a <Button>, or takes its look from ui/looks.ts or ui/controls.tsx, and so
//   does a link drawn as one. Sliders and checkboxes are the shared ones.
// - The glass behind a card or a label is the shared one.
// - Text sizes, corners, colors and weights are the ones styles.css names, in sentence case.
//
// What it can't see, a review must: whether the part chosen is the right one, and whether a
// picked star is a StarPick.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'frontend/src')
const componentsDir = join(src, 'components')
const appsDir = join(componentsDir, 'apps')
const pagesDir = join(src, 'routes')
const routesDir = join(pagesDir, 'apps')

/** Where the looks are made, and the interface every app shares: held only to styles.css's values. */
const SYSTEM = ['components/ui', 'components/apps/viewport']

/** Not held to the rules about looks or values. */
const NOT_HELD = [
  // The labs' frame and the lab drawn in it, whose look is still being worked out.
  'components/labs/shell',
  'components/apps/scale',
  // The logo, and the home page's film.
  'components/brand',
  'components/home/Flythrough.tsx',
]

/** The layouts a page may have, and the file each is in, under components. */
const LAYOUTS = {
  ContentPage: 'layout/ContentPage.tsx',
  AppShell: 'apps/AppLayout.tsx',
  Viewport: 'apps/viewport/Viewport.tsx',
  LabFrame: 'labs/shell/LabFrame.tsx',
  ClassroomPage: 'classroom/ClassroomPage.tsx',
  Cover: 'classroom/Cover.tsx',
}

/** Pages with none of them, and why. */
const NO_LAYOUT = {
  'index.tsx': 'the home page, which is its own',
  'docs/api/interactive.tsx': "Scalar's own page, which isn't ours to lay out",
}

/** The shared looks a button may take. A new one is added to ui/looks.ts, then here. */
const BUTTON_STYLE =
  /\b(?:PLAIN_BUTTON|CHIP|ICON_BUTTON|ROUND_BUTTON|ROW_BUTTON|LINK_BUTTON|LINK_PANEL|MENU_ROW|SEARCH_SUBMIT|SELECT|TAB)\b|\b(?:segment|toggle|buttonLook)\(/

/**
 * What may break a rule (the second argument of `report`, below): the file, how many times,
 * and why. Adding one is a decision for whoever owns the design, not a way past the check.
 */
const EXCEPTIONS = [
  { file: 'frontend/src/components/ui/looks.ts', rule: 'color', count: 1, why: 'the shadow under the glass, black on black' },
  { file: 'frontend/src/components/ui/controls.tsx', rule: 'corner', count: 1, why: 'a segment\'s corner, inside its box\'s by the box\'s padding' },
  { file: 'frontend/src/components/apps/parts.tsx', rule: 'button', count: 1, why: 'Hint\'s ⓘ, which every app shares' },
  { file: 'frontend/src/components/apps/sizes/ZoomBar.tsx', rule: 'control', count: 1, why: 'a zoom with its buttons at either end, and no steps to name' },
  { file: 'frontend/src/components/apps/gaia/StageDialog.tsx', rule: 'glass', count: 1, why: 'the page dimmed behind a dialog, not a card' },
  { file: 'frontend/src/components/layout/SiteHeader.tsx', rule: 'glass', count: 1, why: 'the header turns to glass only once the page scrolls under it' },
  { file: 'frontend/src/components/labs/LabStep.tsx', rule: 'button', count: 1, why: 'the dots of an activity\'s steps, each a link' },
  { file: 'frontend/src/components/apps/neighborhood/NeighborhoodView.tsx', rule: 'color', count: 4, why: 'the legend\'s marks, in the colors the map draws them' },
  { file: 'frontend/src/components/docs/highlight.tsx', rule: 'color', count: 1, why: 'the plain text of VS Code\'s Dark+, the colors code is shown in' },
  { file: 'frontend/src/components/home/Hero.tsx', rule: 'size', count: 1, why: 'the logo across the home page' },
  { file: 'frontend/src/components/labs/LabCard.tsx', rule: 'card', count: 1, why: 'a picture whose drawer opens over it, under a title outside it' },
  { file: 'frontend/src/components/labs/LabCard.tsx', rule: 'color', count: 3, why: 'the shadows a lab\'s card lifts on, and the sheen over its picture' },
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

/** The file an import names, if it is one of the site's own. */
function imported(from, specifier) {
  const base = specifier.startsWith('#/')
    ? join(src, specifier.slice(2))
    : specifier.startsWith('.')
      ? resolve(dirname(from), specifier)
      : null
  if (!base?.startsWith(src + sep)) return null
  return [base, `${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')].find(
    (path) => existsSync(path) && statSync(path).isFile(),
  )
}

/** An import or a re-export, or a lazy import. A type isn't drawn, so `import type` is left out. */
const IMPORT =
  /\b(?:import|export)\s+(?!type\b)[^'";]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g

/** A page and every file under `within` it is made of, the shared interface left out. */
function madeOf(route, within) {
  const files = new Set([route])
  for (const file of files) {
    for (const [, named, lazy] of code(file).matchAll(IMPORT)) {
      const next = imported(file, named ?? lazy)
      if (next?.startsWith(within + sep) && !next.startsWith(join(appsDir, 'viewport') + sep)) files.add(next)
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
  const files = madeOf(page, appsDir)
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

// Every other page's layout. A pathless layout route (`_lab.tsx`) is a frame, not a page, and a
// page that only leads elsewhere draws nothing.
const otherPages = walk(pagesDir).filter((file) => {
  const path = relative(pagesDir, file).split(sep).join('/')
  return file.endsWith('.tsx') && !path.startsWith('apps/') && !/^_[^/]*\.tsx$/.test(path) && /\bcomponent:/.test(code(file))
})
// Drawn by its own name, or given another (`const LabsPage = ContentPage`).
const laidOut = new RegExp(`(?:<|= )(?:${Object.keys(LAYOUTS).join('|')})[\\s>;]`)
for (const page of otherPages) {
  const path = relative(pagesDir, page).split(sep).join('/')
  const frame = /^(_[^/]*)\//.exec(path)?.[1]
  const files = [...madeOf(page, componentsDir), ...(frame ? madeOf(join(pagesDir, `${frame}.tsx`), componentsDir) : [])]
  const has = files.some((file) => laidOut.test(code(file)))
  if (!has && !NO_LAYOUT[path]) {
    report(page, 'layout', `it has none of the shared layouts (${Object.keys(LAYOUTS).join(', ')}); most pages are a ContentPage (layout/ContentPage.tsx)`)
  } else if (has && NO_LAYOUT[path]) {
    problems.push(`scripts/check-design.mjs: ${path} has a shared layout now, so take it out of NO_LAYOUT`)
  }
}
for (const path of Object.keys(NO_LAYOUT)) {
  if (!existsSync(join(pagesDir, path))) problems.push(`scripts/check-design.mjs: NO_LAYOUT names ${path}, which isn't a page`)
}

/** A class with a value of its own where styles.css has names for them. */
const VALUES = [
  {
    rule: 'size',
    pattern: /\btext-\[[^\]\s]*\d(?:px|rem|em|vw|cqw|pt)[^\]\s]*\]/g,
    use: "a text size of its own; use the scale's (text-2xs to text-5xl)",
  },
  {
    rule: 'corner',
    pattern: /\brounded(?:-[a-z]{1,2})?-\[[^\]]*\]/g,
    use: 'a corner of its own; use rounded-sm to rounded-2xl',
  },
  {
    rule: 'color',
    pattern:
      /\b(?:bg|text|border|fill|stroke|from|via|to|ring|outline|decoration|shadow|accent)-(?:\[[^\]]*(?:#[0-9a-fA-F]{3}|rgba?\(|hsla?\(|oklch\(|color-mix\()[^\]]*\]|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b)/g,
    use: 'a color of its own; use one styles.css names (bg-card, text-nebula-soft, border-input)',
  },
  {
    rule: 'case',
    pattern: /(?<=[\s"'`])(?:(?:uppercase|capitalize)(?=[\s"'`])|tracking-[^\s"'`]+)/g,
    use: 'capitals or spaced letters; write it in sentence case, as it should read',
  },
  {
    rule: 'weight',
    pattern: /\bfont-(?:thin|extralight|light|medium|bold|extrabold|black)\b/g,
    use: 'a weight of its own; text is regular or font-semibold, and a title is `heading`',
  },
]

const isUnder = (file, folders) => {
  const path = relative(src, file).split(sep).join('/')
  return folders.some((under) => path === under || path.startsWith(`${under}/`))
}
const held = [...walk(componentsDir), ...walk(pagesDir)].filter((file) => !isUnder(file, NOT_HELD))
for (const file of held) {
  const text = code(file)
  for (const { rule, pattern, use } of VALUES) {
    for (const match of text.matchAll(pattern)) report(file, rule, `${match[0]} is ${use}`, match.index)
  }
}

// The buttons, controls and glass, in everything but the system, which is where they're made.
for (const file of held) {
  if (isUnder(file, SYSTEM)) continue
  const text = code(file)
  for (const match of text.matchAll(/<(button|select|a|[A-Z]\w*Link|Link|PageAnchor|label|summary)(?=[\s>])/g)) {
    const [, element] = match
    const className = classNameOf(openingTag(text, match.index))
    if (isShared(className, text)) continue
    // <Button asChild> gives the link in it its look.
    if (/<(?:Button|Tile)\b[^<]*\basChild\b[^<]*>\s*$/.test(text.slice(0, match.index))) continue
    let use
    if (element === 'select') {
      use = "a <select> with a look of its own; make it ui/input.tsx's <Select> in a form, or give it ui/controls.tsx's SELECT"
    }
    else if (element === 'button') {
      use = "a <button> with a look of its own; make it a <Button> (ui/button.tsx), or give it one of ui/looks.ts's (PLAIN_BUTTON, CHIP, ICON_BUTTON, ROUND_BUTTON, ROW_BUTTON, LINK_BUTTON) or ui/controls.tsx's segment or toggle"
    } else if (BOX.test(className)) {
      use = `a <${element}> drawn as a button or a card of its own; put it in <Button asChild>, or give it LINK_PANEL (ui/looks.ts)`
    }
    if (use) report(file, 'button', use, match.index)
  }
  for (const match of text.matchAll(/<input(?=[\s>])/g)) {
    const type = /\btype="(range|checkbox|radio)"/.exec(openingTag(text, match.index))?.[1]
    if (type) report(file, 'control', `its own ${type} input; use ui/controls.tsx's ${CONTROLS[type]}`, match.index)
  }
  // Where it's used, not where it's imported.
  for (const match of text.matchAll(/(?<=\bcn\(\s*|className=\{)PANEL\b|(?<=["\s])rounded-2xl border bg-card\b/g)) {
    report(file, 'card', 'a card of its own; make it a <Card> (ui/card.tsx), `asChild` around a form or a section', match.index)
  }
  for (const match of text.matchAll(/\bbackdrop-blur(?!-none)/g)) {
    report(file, 'glass', "glass of its own; use ui/looks.ts's GLASS, MENU, or LABEL_GLASS for a label on a drawing", match.index)
  }
}

for (const { file, rule, at, message } of found) {
  const exception = EXCEPTIONS.find((e) => e.file === file && e.rule === rule)
  const total = found.filter((f) => f.file === file && f.rule === rule).length
  if (!exception || total > exception.count) problems.push(`${at}: ${message}`)
}
for (const e of EXCEPTIONS) {
  const total = found.filter((f) => f.file === e.file && f.rule === e.rule).length
  if (total < e.count) problems.push(`scripts/check-design.mjs: the exception for ${e.file} (${e.rule}) allows ${e.count}, but it needs ${total}`)
}

if (problems.length) {
  console.error(`The design system is broken (frontend/DESIGN.md):\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`All ${pages.length + otherPages.length} pages, ${pages.length} of them apps, are made of one design system.`)
