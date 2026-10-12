/**
 * Withhold-glob matching.
 *
 * Node's `path.matchesGlob` is missing before Node 20.17 and prints an
 * ExperimentalWarning on Node 20 and 22, which would pollute the output of a
 * lint run. The withhold lists only need a small, well-defined subset of glob
 * syntax, so this module implements exactly that subset and nothing more:
 *
 * - `*` matches any run of characters within one path segment
 * - `?` matches one character within a path segment
 * - `**` as a whole segment matches zero or more segments, so `**\/x.md`
 *   matches `x.md` at the top level as well as `a/b/x.md`
 * - every other character is literal (no braces, no character classes)
 *
 * Paths are matched in POSIX form (`/` separators).
 */

/**
 * Escape a string for literal use inside a regular expression.
 *
 * @param {string} text - Literal text
 * @returns {string} The same text with regex metacharacters escaped
 */
function escapeRegExp(text) {
  return text.replace(/[.+^${}()|[\]\\]/g, '\\$&')
}

/**
 * Translate one non-`**` path segment.
 *
 * @param {string} segment - A segment such as `RUN-*.md`
 * @returns {string} Regex source matching that segment only
 */
function segmentSource(segment) {
  return segment
    .split('*')
    .map(piece => piece.split('?').map(escapeRegExp).join('[^/]'))
    .join('[^/]*')
}

/**
 * Compile a glob into an anchored regular expression.
 *
 * @param {string} glob - Glob in POSIX form, e.g. `**\/security/**`
 * @returns {RegExp} Expression that tests a whole POSIX path
 */
export function globToRegExp(glob) {
  const segments = glob.split('/')
  let source = ''

  segments.forEach((segment, index) => {
    const last = index === segments.length - 1

    if (segment === '**') {
      // Trailing `**`: anything below. Inner or leading `**`: zero or more
      // whole segments, each ending in a separator.
      source += last ? '.*' : '(?:[^/]+/)*'
    } else {
      source += segmentSource(segment) + (last ? '' : '/')
    }
  })

  return new RegExp(`^${source}$`)
}

/**
 * Build a predicate that tests a path against a list of globs.
 *
 * @param {string[]} globs - Globs in POSIX form
 * @returns {(posixPath: string) => boolean} True when any glob matches
 */
export function globMatcher(globs) {
  const expressions = globs.map(globToRegExp)

  return posixPath => expressions.some(expression => expression.test(posixPath))
}
