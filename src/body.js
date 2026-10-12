/**
 * Markdown body check: unclosed angle-bracket elements.
 *
 * VitePress renders each markdown page to HTML with markdown-it, then compiles
 * that HTML as the template of a Vue single-file component. markdown-it escapes
 * every `<` it does not recognise as raw HTML, so the only angle brackets the
 * Vue compiler ever reads as markup are the page's raw HTML: the `html_inline`
 * and `html_block` tokens. A bare `<slug>` in prose is such raw HTML, an opening
 * element with no closing tag, and the build fails with "Element is missing
 * end tag" at a position in the TRANSFORMED component, a line that matches
 * nothing in the source page. The compiler also stops at the first such page,
 * so a corpus with many offenders costs one build per offender.
 *
 * This module parses the page with markdown-it configured as VitePress
 * configures it, and reports every such element, each at the author's own line,
 * before the build runs. Code spans, fenced and indented code, autolinks,
 * backslash escapes and HTML comments never reach the check, because the parser
 * does not emit them as raw HTML.
 *
 * What counts as a fault: an element in the page's raw HTML that names no known
 * HTML or VitePress tag, is not self-closing, and whose closing tag appears
 * nowhere in the page's raw HTML.
 */

import MarkdownIt from 'markdown-it'

import { frontmatterLineCount } from './frontmatter.js'

/**
 * Tags HTML and VitePress understand, including the HTML void elements, which
 * never take a closing tag. These are the author's business, not this check's:
 * a closing tag may legitimately sit far from its opener, so they are skipped
 * rather than balance-checked.
 */
const KNOWN_TAGS = new Set([
  'a', 'abbr', 'area', 'b', 'badge', 'base', 'blockquote', 'body', 'br', 'button',
  'code', 'col', 'colgroup', 'dd', 'details', 'div', 'dl', 'dt', 'em', 'embed',
  'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr',
  'html', 'i', 'iframe', 'img', 'input', 'kbd', 'li', 'link', 'mark', 'meta',
  'ol', 'p', 'picture', 'pre', 'q', 's', 'script', 'section', 'small', 'source',
  'span', 'strong', 'style', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
  'template', 'tfoot', 'th', 'thead', 'tr', 'track', 'u', 'ul', 'video', 'wbr',
  // VitePress built-in components.
  'ClientOnly', 'Content', 'Badge'
])

/**
 * An opening element: `<name`, then anything that is not another angle
 * bracket, then `>`.
 *
 * Applied only to raw HTML, which reaches the Vue compiler verbatim. Vue's
 * tokenizer commits to a tag the moment it sees `<` followed by a letter, so
 * inside an HTML block a comparison such as `R<G<B ... >` really is an element
 * to Vue and is reported.
 */
const ELEMENT = /<([A-Za-z_][A-Za-z0-9_.-]*)([^<>]*)>/g

/** A closing tag, naming the element it closes. */
const CLOSING = /<\/([A-Za-z_][A-Za-z0-9_.-]*)\s*>/g

/** An HTML comment. Its content is never markup. */
const COMMENT = /<!--[\s\S]*?-->/g

/** The parser VitePress uses, with the options VitePress sets. */
const parser = new MarkdownIt({ html: true, linkify: true })

// Record where each inline HTML token starts in its inline source, so a fault
// in a multi-line paragraph is reported at its own line. Child tokens carry no
// position of their own.
const htmlInlineRule = parser.inline.ruler.__rules__.find(rule => rule.name === 'html_inline')?.fn

if (!htmlInlineRule) {
  throw new Error('markdown-it has no html_inline rule; this markdown-it version is not supported')
}

parser.inline.ruler.at('html_inline', (state, silent) => {
  const start = state.pos
  const matched = htmlInlineRule(state, silent)

  if (matched && !silent) {
    state.tokens[state.tokens.length - 1].meta = { offset: start }
  }

  return matched
})

/**
 * Blank a region to spaces, keeping newlines so line offsets survive.
 *
 * @param {string} text - The matched region
 * @returns {string} A string of the same length with only the newlines kept
 */
function blank(text) {
  return text.replace(/[^\n]/g, ' ')
}

/**
 * Count newlines in a string.
 *
 * @param {string} text - Any text
 * @returns {number} Number of `\n` characters
 */
function newlines(text) {
  return text.split('\n').length - 1
}

/**
 * Every piece of raw HTML in a markdown body, with the 0-based body line it
 * starts on.
 *
 * @param {string} body - Markdown with any frontmatter removed
 * @returns {Array<{html: string, line: number}>} Raw HTML in document order,
 *   with comments blanked
 */
function rawHtml(body) {
  const found = []
  // Table-cell inline tokens carry no map; their row token, met just before,
  // does. A cell holds a single line, so the row's first line is exact.
  let lastLine = 0

  for (const token of parser.parse(body, {})) {
    if (token.map) lastLine = token.map[0]

    if (token.type === 'html_block') {
      found.push({ html: token.content, line: token.map[0] })
    } else if (token.type === 'inline' && token.children) {
      for (const child of token.children) {
        if (child.type !== 'html_inline') continue

        const before = token.content.slice(0, child.meta.offset)

        found.push({ html: child.content, line: lastLine + newlines(before) })
      }
    }
  }

  return found.map(({ html, line }) => ({ html: html.replace(COMMENT, blank), line }))
}

/**
 * Every unclosed placeholder element in one document.
 *
 * @param {string} source - Full document text, frontmatter included
 * @returns {Array<{line: number, text: string, reason: string}>} One entry per
 *   fault, in document order: `line` is the 1-based FILE line where the
 *   element starts, `text` the element exactly as written, and `reason` a
 *   one-line message naming it. Empty when the document is clean
 */
export function findUnclosedElements(source) {
  // VitePress strips frontmatter before markdown-it sees the page, so parse the
  // body alone and shift its lines back to file lines.
  const skipped = frontmatterLineCount(source)
  const body = source.split('\n').slice(skipped).join('\n')
  const pieces = rawHtml(body)

  const closed = new Set()

  for (const { html } of pieces) {
    for (const match of html.matchAll(CLOSING)) closed.add(match[1])
  }

  const faults = []

  for (const { html, line } of pieces) {
    for (const match of html.matchAll(ELEMENT)) {
      const name = match[1]

      if (KNOWN_TAGS.has(name)) continue
      // A self-closing element (`<Foo/>`) opens nothing.
      if (match[2].trimEnd().endsWith('/')) continue
      // A matching close anywhere means the author meant it as markup.
      if (closed.has(name)) continue

      const text = match[0]
      const shown = text.replace(/\s*\n\s*/g, ' ')

      faults.push({
        line: skipped + line + newlines(html.slice(0, match.index)) + 1,
        text,
        reason: `unclosed element ${shown}: Vue reads it as an HTML tag; wrap it in backticks or close it`
      })
    }
  }

  return faults
}
