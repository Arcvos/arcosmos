// Lets tla 0.0.22 run on Windows, preloaded by check.mjs (node --import). The checker itself
// isn't changed. It fails there in two ways:
//
// - It looks for a package.json by walking up "/"-separated folders, and never ends at "C:\".
// - It loads a model as a made-up module at "file:///<name>", which without a drive letter
//   isn't an absolute file URL on Windows.
//
// So tla alone gets POSIX paths with no drive letter, through each way it reaches them: its
// node:path imports, process.getBuiltinModule() and TypeScript's ts.sys. And its made-up
// modules get a drive. Delete this once a release of tla runs on Windows without it.
import { createRequire, registerHooks } from 'node:module'
import posix, { toPosix } from './posix-path.mjs'

const DRIVE = process.cwd().slice(0, 2)
const POSIX_PATH = new URL('./posix-path.mjs', import.meta.url).href
/** "file:///x" as "file:///C:/x", leaving a URL that has its drive. */
const onDrive = (url) => (typeof url === 'string' ? url.replace(/^file:\/\/\/(?![A-Za-z]:)/, `file:///${DRIVE}/`) : url)

registerHooks({
  resolve(specifier, context, next) {
    const forTla = context.parentURL?.includes('/node_modules/tla/')
    if (forTla && (specifier === 'node:path' || specifier === 'path')) return { url: POSIX_PATH, format: 'module', shortCircuit: true }
    return next(specifier, context)
  },
})

const builtin = process.getBuiltinModule.bind(process)
const fs = builtin('node:fs')
const url = builtin('node:url')
const nodeModule = builtin('node:module')

const realpathSync = Object.assign(
  (path, options) => toPosix(fs.realpathSync(path, options)),
  { native: (path, options) => toPosix(fs.realpathSync.native(path, options)) },
)
const posixFs = new Proxy(fs, { get: (target, key) => (key === 'realpathSync' ? realpathSync : Reflect.get(target, key)) })
const posixUrl = { ...url, fileURLToPath: (from) => toPosix(url.fileURLToPath(onDrive(String(from)))) }

/** The made-up modules tla has asked for, by their URL on this drive. */
const made = new Map()
const asMade = (real) => made.get(real) ?? real
const posixModule = new Proxy(nodeModule, {
  get(target, key) {
    if (key === 'registerHooks') {
      return (hooks) => nodeModule.registerHooks({
        resolve(specifier, context, next) {
          const found = hooks.resolve(asMade(specifier), context, next)
          return [...made.values()].includes(found.url) ? { ...found, url: onDrive(found.url) } : found
        },
        load: (from, context, next) => hooks.load(asMade(from), context, next),
      })
    }
    if (key === 'createRequire') {
      return (from) => {
        const require = nodeModule.createRequire(from)
        const requireMade = (id) => {
          const real = onDrive(id)
          if (real === id) return require(id)
          made.set(real, id)
          delete require.cache[url.fileURLToPath(real)]
          return require(real)
        }
        return Object.assign(requireMade, { cache: require.cache, resolve: (id) => toPosix(require.resolve(id)) })
      }
    }
    return Reflect.get(target, key)
  },
})

const SHIMS = { 'node:module': posixModule, 'node:path': posix, 'node:fs': posixFs, 'node:url': posixUrl }
process.getBuiltinModule = (id) => SHIMS[id] ?? builtin(id)

// The TypeScript tla compiles models with is its own dependency.
const tla = createRequire(import.meta.url).resolve('tla/package.json')
const { sys } = createRequire(tla)('@typescript/typescript6')
sys.resolvePath = (path) => posix.resolve(path)
for (const name of ['realpath', 'getCurrentDirectory', 'getExecutingFilePath']) {
  const original = sys[name].bind(sys)
  sys[name] = (...args) => toPosix(original(...args))
}
