/**
 * Markdown body check: HTML the Vue template compiler refuses.
 *
 * VitePress renders each page to HTML, then compiles that HTML as the template
 * of a Vue component. A bare `<slug>` or `<table>` in prose is an opening tag
 * with no closing tag, and the build fails at a position in the TRANSFORMED
 * component, a line that matches nothing in the source page. It also stops at
 * the first such page, so a corpus with many offenders costs one build per
 * offender.
 *
 * Whether a page is refused is Vue's decision, so this module asks Vue's own
 * parser instead of keeping a list of tags or counting openers and closers: a
 * `<div>` opened in one paragraph and closed in another is balanced on paper
 * and still breaks the build.
 *
 * Vue's error list is not a list of the author's mistakes, though. When a
 * parent closes over several open tags it names only the innermost, and a tag
 * that swallows the rest of the page makes every element around it look
 * unclosed. So one mistake is taken at a time: record it, blank it out, and
 * parse again, which uncovers what it hid and removes what it caused.
 */

import { ErrorCodes, parse } from '@vue/compiler-dom'

import { frontmatterLineCount } from './frontmatter.js'
import { faultReason, pageReason } from './reason.js'
import { newlines, renderPage } from './render.js'

/** Errors that change how the rest of the page is read, so they are blanked. */
const CASCADING = new Set([
  ErrorCodes.X_MISSING_END_TAG,
  ErrorCodes.X_INVALID_END_TAG,
  ErrorCodes.X_MISSING_INTERPOLATION_END
])

/**
 * A comment, or a tag as Vue delimits it: a `>` inside a quoted attribute value
 * does not end the tag. Comments are matched so that a tag inside one is not.
 */
const MARKUP = /<!--[\s\S]*?-->|<\/?[A-Za-z](?:=\s*(?:"[^"]*"|'[^']*')|=(?!\s*["'])|[^>=])*>/g

/** The start of a Vue expression. */
const MUSTACHE = '{{'

/**
 * A mistake traced back to the author's text.
 *
 * @typedef {Object} Mistake
 * @property {import('@vue/compiler-dom').CompilerError} error - Vue's error
 * @property {number} at - Offset in the rendered HTML where the text starts
 * @property {string} text - The text exactly as written
 * @property {number} line - 0-based body line it starts on
 */

/**
 * Every error Vue's parser reports for a template.
 *
 * @param {string} html - Rendered page
 * @returns {Array<{code?: number, message: string, offset: number}>} Errors in
 *   the order Vue raises them. An error at the end of the input means a tag or
 *   comment never ended
 */
function templateErrors(html) {
  const errors = []

  try {
    parse(html, {
      onError: ({ code, message, loc }) => errors.push({ code, message, offset: loc.start.offset })
    })
  } catch (err) {
    // Some malformed directives crash the parser, and with it the build. The
    // page is refused either way, so it is a fault, not a failure of this tool.
    errors.push({ message: err.message, offset: html.length })
  }

  return errors
}

/**
 * Trace an error back to what the author wrote.
 *
 * @param {{code?: number, message: string, offset: number}} error - Vue's error
 * @param {string} html - Rendered page the offset points into
 * @param {import('./render.js').Chunk[]} chunks - Where the HTML came from
 * @returns {Mistake|null} The mistake, or null when the error sits on markup
 *   the author did not write
 */
function traceError(error, html, chunks) {
  const chunk = chunks.find(({ start, end }) => error.offset >= start && error.offset < end)

  if (!chunk) return null

  if (error.code === ErrorCodes.X_MISSING_INTERPOLATION_END) {
    // Only the author writes `{{`, in raw HTML or not. The unclosed one is the
    // first after the last `}}` of its block.
    const { source } = chunk
    const index = source.indexOf(MUSTACHE, source.lastIndexOf('}}') + 1)

    return {
      error,
      at: error.offset,
      text: MUSTACHE,
      line: chunk.line + newlines(source.slice(0, Math.max(index, 0)))
    }
  }

  if (!chunk.raw) return null

  const markup = html.slice(chunk.start, chunk.end)
  const inside = error.offset - chunk.start
  const tag = [...markup.matchAll(MARKUP)]
    .find(({ index, 0: text }) => inside >= index && inside < index + text.length)
  // Not a tag (`<?php ?>`, CDATA): show the line of HTML it is on.
  const index = tag ? tag.index : markup.lastIndexOf('\n', inside) + 1
  const text = tag ? tag[0] : markup.slice(index).split('\n')[0]

  return { error, at: chunk.start + index, text, line: chunk.line + newlines(markup.slice(0, index)) }
}

/**
 * Every mistake in a rendered page that can be traced to the author's text.
 *
 * Each round blanks the text of one mistake, so there are at most as many
 * rounds as tags and `{{` in the page.
 *
 * @param {string} rendered - Rendered page
 * @param {import('./render.js').Chunk[]} chunks - Where the HTML came from
 * @returns {{mistakes: Mistake[], untraced: Object|null}} The mistakes in page
 *   order, and the first error when the page is refused but none was traced
 */
function findMistakes(rendered, chunks) {
  // One mistake per tag, by offset. Blanking keeps the length, so offsets hold
  // from one round to the next.
  const found = new Map()
  let html = rendered
  let errors = templateErrors(html)
  const [firstError = null] = errors

  while (errors.length > 0) {
    let cause = null

    for (const error of errors) {
      // The rest of the page was swallowed: what follows is a consequence.
      if (error.offset >= html.length) break

      const mistake = traceError(error, html, chunks)

      if (!mistake) continue

      if (CASCADING.has(error.code)) {
        cause = mistake
        break
      }

      if (!found.has(mistake.at)) found.set(mistake.at, mistake)
    }

    if (!cause) break

    found.set(cause.at, cause)

    const end = cause.at + cause.text.length
    const blanked = html.slice(0, cause.at) + cause.text.replace(/[^\n]/g, ' ') + html.slice(end)

    if (blanked === html) break

    html = blanked
    errors = templateErrors(html)
  }

  const mistakes = [...found.values()].sort((a, b) => a.at - b.at)

  return { mistakes, untraced: mistakes.length > 0 ? null : firstError }
}

/**
 * Every fault in one document that makes the Vue compiler refuse it.
 *
 * @param {string} source - Full document text, frontmatter included
 * @returns {Array<{line: number, text: string, reason: string}>} One entry per
 *   fault, in document order: `line` is the 1-based FILE line where the tag
 *   starts, `text` the tag exactly as written, and `reason` a one-line message
 *   naming it. A refused page whose error cannot be traced to a tag gets one
 *   entry with an empty `text`, on the line of the block Vue stopped at, or on
 *   the first body line when there is none. Empty when the build accepts the
 *   page
 */
export function findUnclosedElements(source) {
  // VitePress strips frontmatter before rendering, so render the body alone and
  // shift its lines back to file lines.
  const skipped = frontmatterLineCount(source)
  const { html, chunks } = renderPage(source.split('\n').slice(skipped).join('\n'))
  const { mistakes, untraced } = findMistakes(html, chunks)

  if (untraced) {
    // Generated markup knows the block it was made for. An error at the end of
    // the page belongs to no block.
    const block = chunks.find(({ start, end }) => untraced.offset >= start && untraced.offset < end)

    return [{ line: skipped + (block?.line ?? 0) + 1, text: '', reason: pageReason(untraced) }]
  }

  return mistakes.map(({ error, text, line }) => ({
    line: skipped + line + 1,
    text,
    reason: faultReason(error, text)
  }))
}
