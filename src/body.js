/**
 * Markdown body check: unclosed angle-bracket elements.
 *
 * VitePress compiles every markdown page as a Vue single-file component, so a
 * bare `<slug>` in prose is not text. It is an opening element with no closing
 * tag, and the build fails with "Element is missing end tag" at a position in
 * the TRANSFORMED component, a line that matches nothing in the source page.
 * The compiler also stops at the first such page, so a corpus with many
 * offenders costs one build per offender.
 *
 * This module reports every such element in a page, each at the author's own
 * line, before the build runs.
 *
 * What counts as a fault: an angle-bracket construct that Vue would read as an
 * element, that names no known HTML or VitePress tag, that is not self-closing,
 * and whose closing tag appears nowhere in the page. Anything inside a fenced
 * block or an inline code span is ignored.
 *
 * Masking is offset-preserving: code regions are blanked to spaces (newlines
 * kept) rather than removed, so a match index in the masked text maps to the
 * same position in the original and the reported line is the author's line.
 */

/**
 * Tags HTML and VitePress understand. These are the author's business, not this
 * check's: a closing tag may legitimately sit far from its opener, so they are
 * skipped rather than balance-checked.
 */
const KNOWN_TAGS = new Set([
  'a', 'abbr', 'b', 'badge', 'blockquote', 'body', 'br', 'button', 'code', 'col',
  'colgroup', 'dd', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'html', 'i', 'iframe', 'img',
  'input', 'kbd', 'li', 'mark', 'ol', 'p', 'picture', 'pre', 'q', 's', 'script',
  'section', 'small', 'source', 'span', 'strong', 'style', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'template', 'tfoot', 'th', 'thead', 'tr', 'u',
  'ul', 'video',
  // VitePress built-in components.
  'ClientOnly', 'Content', 'Badge'
])

/**
 * An opening element: `<name`, then anything that is not another angle
 * bracket, then `>`.
 *
 * Deliberately as permissive as Vue's tokenizer, which commits to a tag the
 * moment it sees `<` followed by a letter and reads whatever follows as
 * attributes. A comparison such as `R<G<B)` followed by a `>` later on really
 * is an element to Vue, so it is reported. A narrower pattern (requiring `>` or
 * whitespace right after the name) would let those through and the build would
 * still fail.
 */
const ELEMENT = /<([A-Za-z_][A-Za-z0-9_.-]*)([^<>]*)>/g

/** A fenced code block, from its opening fence to the matching closing one. */
const FENCE = /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[^\n]*$/gm

/**
 * An inline code span: a backtick run, content, and a closing run of the SAME
 * length. The lookarounds keep a run from matching part of a longer run, so
 * ``a ` b`` is one span whose content holds a single backtick.
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g

/** A paragraph boundary: a line holding nothing but whitespace. */
const BLANK_LINE = /(\n[ \t]*\n)/

/**
 * Blank a region to spaces, keeping newlines so line numbers survive.
 *
 * @param {string} text - The matched region
 * @returns {string} A string of the same length with only the newlines kept
 */
function blank(text) {
  return text.replace(/[^\n]/g, ' ')
}

/**
 * Blank inline code spans, pairing backticks within one paragraph only.
 *
 * In CommonMark a code span never crosses a paragraph boundary, and an unpaired
 * backtick is literal text. Pairing across the whole document instead would let
 * one stray backtick shift every later pairing, hiding real faults or inventing
 * false ones far from the stray character.
 *
 * @param {string} text - Document text with fenced blocks already blanked
 * @returns {string} Same length, with code spans blanked
 */
function maskCodeSpans(text) {
  // The capturing split keeps the separators, at the odd indices.
  return text
    .split(BLANK_LINE)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(CODE_SPAN, blank)))
    .join('')
}

/**
 * Hide fenced blocks, then inline code spans, without moving anything.
 *
 * Fences go first: once blanked they are whitespace-only lines, so they also
 * act as paragraph boundaries for the span pass.
 *
 * @param {string} source - Full document text
 * @returns {string} Same length as `source`, with code regions blanked
 */
function maskCode(source) {
  return maskCodeSpans(source.replace(FENCE, blank))
}

/**
 * Every unclosed placeholder element in one document.
 *
 * @param {string} source - Full document text
 * @returns {Array<{line: number, text: string, reason: string}>} One entry per
 *   fault, in document order: `line` is the 1-based line where the element
 *   starts, `text` the element exactly as written, and `reason` a one-line
 *   message naming it. Empty when the document is clean
 */
export function findUnclosedElements(source) {
  const masked = maskCode(source)
  const faults = []

  for (const match of masked.matchAll(ELEMENT)) {
    const name = match[1]

    if (KNOWN_TAGS.has(name)) continue
    // A self-closing element (`<Foo/>`) opens nothing.
    if (match[2].trimEnd().endsWith('/')) continue
    // A matching close anywhere means the author meant it as markup.
    if (masked.includes(`</${name}>`)) continue

    // Read from the ORIGINAL text: the mask only located it.
    const text = source.slice(match.index, match.index + match[0].length)
    const shown = text.replace(/\s*\n\s*/g, ' ')

    faults.push({
      line: source.slice(0, match.index).split('\n').length,
      text,
      reason: `unclosed element ${shown}: Vue reads it as an HTML tag; wrap it in backticks or close it`
    })
  }

  return faults
}
