/**
 * Frontmatter check.
 *
 * VitePress parses each page's frontmatter as YAML. An unquoted colon in a
 * value (`title: Setup: the basics`) is a YAML error, but the build only
 * surfaces it late, wrapped in a bundler stack trace that names the parser
 * rather than the page. This module finds that fault up front and reports it
 * at the line of the page that carries it.
 *
 * The block goes to a real YAML parser, never a hand-rolled scan, so the check
 * agrees with what the site build will do.
 */

import { load as parseYaml, YAMLException } from 'js-yaml'

/** Opening and closing frontmatter delimiter. */
const DELIMITER = '---'

/**
 * Locate the frontmatter block of a markdown document.
 *
 * An unterminated block is not frontmatter: VitePress treats it as body text,
 * so it is not reported here either.
 *
 * @param {string} source - Full document text
 * @returns {string|null} The raw YAML between the delimiters, or null when the
 *   document has no (terminated) frontmatter
 */
function extractFrontmatter(source) {
  const closing = closingDelimiter(source)

  if (closing === -1) {
    return null
  }

  return source.split('\n').slice(1, closing).join('\n')
}

/**
 * Index of the line holding the closing frontmatter delimiter.
 *
 * @param {string} source - Full document text
 * @returns {number} 0-based line index of the closing `---`, or -1 when the
 *   document has no (terminated) frontmatter
 */
function closingDelimiter(source) {
  const lines = source.split('\n')

  if (lines[0].trim() !== DELIMITER) {
    return -1
  }

  return lines.findIndex((line, index) => index > 0 && line.trim() === DELIMITER)
}

/**
 * Number of leading lines the frontmatter block occupies, delimiters included.
 * VitePress removes them before rendering the page body, valid YAML or not.
 *
 * @param {string} source - Full document text
 * @returns {number} Lines to skip to reach the body; 0 without frontmatter
 */
export function frontmatterLineCount(source) {
  return closingDelimiter(source) + 1
}

/**
 * Parse a document's frontmatter and report the first YAML error in it.
 *
 * A YAML parser stops at its first error, so a block yields at most one fault.
 * The line is a FILE line: the opening `---` is line 1, so the first YAML line
 * is line 2.
 *
 * @param {string} source - Full document text
 * @returns {{line: number, reason: string}|null} The fault, or null when the
 *   frontmatter parses or the document has none. `reason` is a one-line cause,
 *   never a rendered snippet
 */
export function lintFrontmatter(source) {
  const frontmatter = extractFrontmatter(source)

  if (frontmatter === null) {
    return null
  }

  try {
    parseYaml(frontmatter)
  } catch (err) {
    // Only a YAML syntax error is a content fault; anything else is unexpected.
    if (!(err instanceof YAMLException)) {
      throw err
    }

    const line = err.mark && Number.isInteger(err.mark.line) ? err.mark.line + 2 : 1
    const cause = err.reason || String(err.message).split('\n')[0]

    return { line, reason: `invalid frontmatter YAML: ${cause} (quote values that contain ": ")` }
  }

  return null
}
