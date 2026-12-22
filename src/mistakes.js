/**
 * From Vue's error list to the author's mistakes.
 *
 * The list is not one entry per mistake. When a parent closes over several open
 * tags Vue names only the innermost, a tag that swallows the rest of the page
 * makes every element around it look unclosed, and a `<p>` in a paragraph is
 * reported on the generated `<p>` around it. So one mistake is taken at a time:
 * find it, take it out of the page, and parse again, which uncovers what it hid
 * and removes what it caused.
 */

import { ErrorCodes } from '@vue/compiler-dom'

import { FURTHER_TRIES_PER_PAGE, explain } from './cause.js'
import { PAIRING, templateErrors } from './template.js'
import { MUSTACHE, chunkAt, markupAt, written } from './trace.js'

/**
 * A mistake, or an error that no text of the author explains.
 *
 * @typedef {Object} Mistake
 * @property {'open'|'close'|'expression'|'comment'|'tag'|'malformed'|'page'} kind
 *   An unclosed tag, a stray closing tag, an unclosed `{{`, a comment that never
 *   ends, a tag that never ends, a malformed tag, or an unexplained error
 * @property {number} at - Offset in the rendered HTML
 * @property {number} line - 0-based body line
 * @property {string} text - The text exactly as written; empty for `page`
 * @property {string} message - Vue's message
 */

/**
 * What kind of mistake a piece of text is.
 *
 * @param {import('./trace.js').Written} culprit - The text
 * @param {import('./template.js').TemplateError} error - The error it causes
 * @returns {Mistake['kind']} The kind
 */
function kindOf({ text, endless }, { code }) {
  if (endless) return endless
  if (text === MUSTACHE) return 'expression'
  if (!PAIRING.has(code)) return 'malformed'

  return text.startsWith('</') ? 'close' : 'open'
}

/**
 * Every mistake in a rendered page.
 *
 * Each round takes one mistake out of the page, so there are at most as many
 * rounds as tags and `{{` in it.
 *
 * @param {string} rendered - Rendered page
 * @param {import('./render.js').Chunk[]} chunks - Where the HTML came from
 * @returns {Mistake[]} The mistakes in page order; empty when Vue accepts the page
 */
export function findMistakes(rendered, chunks) {
  // One mistake per tag, by offset. Taking one out keeps the length of the page,
  // so offsets hold from one round to the next.
  const found = new Map()
  let page = rendered
  let unexplained
  // Errors searched without success. The search is slow, so it is not repeated
  // on every round, only once more when nothing else is left to find.
  const searched = new Set()
  const fatal = new Set()
  const budget = { left: FURTHER_TRIES_PER_PAGE }

  const record = (kind, { at, line, text }, message) => {
    // Earlier rounds may have blanked part of it, so quote the page as rendered.
    const original = rendered.slice(at, at + text.length)
    // A comment that never ends can run over the whole page: show its first line.
    const shown = kind === 'comment' ? original.split('\n')[0] : original

    found.set(at, { kind, at, line, text: shown, message })
  }

  /**
   * Take the first mistake out of the page.
   *
   * @returns {string|null} The page without it, or null when none was found
   */
  const nextPage = () => {
    const errors = templateErrors(page)

    unexplained = []

    for (const error of errors) {
      const { code, offset, message } = error
      const named = code === ErrorCodes.X_MISSING_INTERPOLATION_END
        ? written(page, chunkAt(chunks, offset), offset, MUSTACHE)
        : markupAt(page, chunks, offset, !PAIRING.has(code))

      // An error inside a complete tag has no consequences, so the tag can stay.
      if (named && !named.endless && !PAIRING.has(code)) {
        if (!found.has(named.at)) record(kindOf(named, error), named, message)
        continue
      }

      const key = `${code}:${offset}`
      const explanation = searched.has(key) ? null : explain(page, chunks, errors, error, named, budget)

      if (explanation) {
        const { culprit, html } = explanation

        // A tag that never ends or crashes the parser keeps that reason: until
        // it is mended nothing can tell whether it is closed.
        if (!found.has(culprit.at) || PAIRING.has(code) && !fatal.has(culprit.at)) {
          record(kindOf(culprit, error), culprit, message)
        }

        if (culprit.endless || error.crashed) fatal.add(culprit.at)

        // What a comment hides cannot be told from what it was meant to hide.
        return culprit.endless === 'comment' ? null : html
      }

      searched.add(key)
      unexplained.push(error)
      // The parser stopped here, so what follows is a consequence.
      if (offset >= page.length) break
    }

    return null
  }

  for (let before = null; before !== page;) {
    before = page
    searched.clear()

    for (let next = nextPage(); next !== null; next = nextPage()) page = next
  }

  const blocks = new Set()

  for (const { offset, message } of unexplained) {
    // Generated markup knows the block it was made for. An error at the end of
    // the page belongs to none.
    const line = chunkAt(chunks, offset)?.line ?? 0

    if (blocks.has(line)) continue

    blocks.add(line)
    record('page', { at: offset, line, text: '' }, message)
  }

  return [...found.values()].sort((a, b) => a.at - b.at)
}
