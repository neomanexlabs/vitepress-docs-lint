/**
 * Vue's template parser, in a copy of its own that can be replaced.
 *
 * The parser keeps its state in module variables, and a page that ends inside a
 * tag with `v-pre` leaves it in the mode that ignores `{{`. Parsing something
 * else does not clear that mode, so every later page would pass whatever `{{` it
 * holds. Only a freshly loaded parser is clean.
 */

import { createRequire } from 'node:module'
import { dirname, sep } from 'node:path'

const require = createRequire(import.meta.url)

/** A template with exactly one error, unless the parser ignores `{{`. */
const CANARY = '{{'

let parse = null

/**
 * Load a parser nobody else uses. The module cache is left as it was, so a
 * program that uses this package and Vue keeps its own copy.
 *
 * @returns {typeof import('@vue/compiler-dom').parse} The parser
 */
function loadParser() {
  const dom = require.resolve('@vue/compiler-dom')
  const core = createRequire(dom).resolve('@vue/compiler-core')
  const roots = [dom, core].map(path => dirname(path) + sep)
  const takeOut = () => Object.keys(require.cache)
    .filter(path => roots.some(root => path.startsWith(root)))
    .map(path => {
      const entry = [path, require.cache[path]]

      delete require.cache[path]
      return entry
    })
  const shared = takeOut()

  try {
    return require(dom).parse
  } finally {
    takeOut()
    for (const [path, module] of shared) require.cache[path] = module
  }
}

/**
 * Whether the parser still reads `{{`.
 *
 * @returns {boolean} False when the last template left it ignoring them
 */
function isClean() {
  let errors = 0

  parse(CANARY, { onError: () => { errors += 1 } })

  return errors > 0
}

/**
 * Parse a template with a parser no earlier template has affected.
 *
 * @param {string} html - Template
 * @param {(error: import('@vue/compiler-dom').CompilerError) => void} onError -
 *   Called for every error
 * @returns {void}
 * @throws When the template crashes the parser
 */
export function parseTemplate(html, onError) {
  parse ??= loadParser()

  try {
    parse(html, { onError })
  } finally {
    if (!isClean()) parse = null
  }
}
