// node:path for tla on Windows (posix-paths.mjs): POSIX paths in and out, with no drive letter.
// Node takes "/Users/..." as a path on the current drive.
import path from 'node:path'

export const toPosix = (p) => (typeof p === 'string' ? p.replaceAll('\\', '/').replace(/^[A-Za-z]:(?=\/)/, '') : p)

const on = (name) => (...paths) => path.posix[name](...paths.map(toPosix))
export const resolve = on('resolve')
export const join = on('join')
export const dirname = on('dirname')
export const basename = on('basename')
export const relative = on('relative')
export const normalize = on('normalize')
export const isAbsolute = on('isAbsolute')
export const extname = on('extname')
export const delimiter = path.delimiter
export const sep = '/'
export default { ...path.posix, resolve, join, dirname, basename, relative, normalize, isAbsolute, extname, delimiter, sep }
