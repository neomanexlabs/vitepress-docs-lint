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
 * Whether a page is refused is Vue's decision, so the check asks Vue's own
 * parser instead of keeping a list of tags or counting openers and closers: a
 * `<div>` opened in one paragraph and closed in another is balanced on paper
 * and still breaks the build.
 */

import { frontmatterLineCount } from './frontmatter.js'
import { findMistakes } from './mistakes.js'
import { faultReason } from './reason.js'
import { renderPage } from './render.js'

/**
 * Every fault in one document that makes the Vue compiler refuse it.
 *
 * @param {string} source - Full document text, frontmatter included
 * @returns {Array<{line: number, text: string, reason: string}>} One entry per
 *   fault, in document order: `line` is the 1-based FILE line where the tag
 *   starts, `text` the tag exactly as written (for a comment that never ends,
 *   its first line), and `reason` a one-line message naming it. An error no text
 *   of the author explains has an empty `text` and the line of the block Vue
 *   stopped at. Empty when the build accepts the page
 */
export function findUnclosedElements(source) {
  // VitePress strips frontmatter before rendering, so render the body alone and
  // shift its lines back to file lines.
  const skipped = frontmatterLineCount(source)
  const { html, chunks } = renderPage(source.split('\n').slice(skipped).join('\n'))

  return findMistakes(html, chunks).map(mistake => ({
    line: skipped + mistake.line + 1,
    text: mistake.text,
    reason: faultReason(mistake)
  }))
}
