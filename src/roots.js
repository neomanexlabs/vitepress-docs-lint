/**
 * Which declared source root owns a file.
 *
 * The CLI lints a file only when a root declared in the manifest contains it,
 * and matches withhold globs against the path relative to that root. Pure
 * path arithmetic: no filesystem access.
 */

import { isAbsolute, relative, sep } from 'node:path'

import { SKIP_DIRECTORIES } from './lint.js'

/**
 * Whether `path` sits inside `dir` (or is `dir`).
 *
 * @param {string} dir - Absolute directory
 * @param {string} path - Absolute path
 * @returns {boolean} True when inside
 */
export function isInside(dir, path) {
  const rel = relative(dir, path)

  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * The deepest declared root containing a file, so overlapping roots never lint
 * a file twice and withhold globs see the most specific relative path. A file
 * under a skipped directory (`node_modules`, `.git`, `.vitepress`) of a root is
 * not owned by that root.
 *
 * @param {string[]} roots - Absolute source roots
 * @param {string} path - Absolute file path
 * @returns {string|undefined} The owning root, or undefined when none contains it
 */
export function owningRoot(roots, path) {
  return roots
    .filter(root => isInside(root, path) && !relative(root, path).split(sep).some(s => SKIP_DIRECTORIES.has(s)))
    .sort((a, b) => b.length - a.length)[0]
}
