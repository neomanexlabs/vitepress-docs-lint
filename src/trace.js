/**
 * From an offset in rendered HTML back to the text the author wrote.
 */

import { newlines } from './text.js'

/**
 * Markup as Vue delimits it: a `>` inside a quoted attribute value does not end
 * a tag, and a `<` after a space in a tag means the tag before it was left
 * unfinished. Comments are matched so that a tag inside one is not. The groups
 * match what never ends: a comment runs to the end of its text, a tag is shown
 * to the end of its line.
 */
const MARKUP = new RegExp([
  /<!--[\s\S]*?-->/,
  /(?<comment><!--[\s\S]*)/,
  /<[?!][^>]*>/,
  /<\/?[A-Za-z](?:=\s*(?:"[^"]*"|'[^']*')|=(?!\s*["'])|[^>=\s]|\s(?!<))*>/,
  /(?<tag><\/?[A-Za-z][^\n]*)/,
  /<[^<\n]*/
].map(({ source }) => source).join('|'), 'g')

/** The start of a Vue expression. */
export const MUSTACHE = '{{'

/**
 * Text of the author in the rendered HTML.
 *
 * @typedef {Object} Written
 * @property {number} at - Offset where it starts
 * @property {string} text - The text exactly as written
 * @property {number} line - 0-based body line it starts on
 * @property {'comment'|'tag'|null} endless - What never ends, if it does not
 */

/**
 * The chunk an offset falls in.
 *
 * @param {import('./render.js').Chunk[]} chunks - Chunks of the page
 * @param {number} offset - Offset in the rendered HTML
 * @returns {import('./render.js').Chunk|undefined} The chunk; none for an offset
 *   at the end of the page
 */
export function chunkAt(chunks, offset) {
  return chunks.find(({ start, end }) => offset >= start && offset < end)
}

/**
 * Author text of a known length at an offset.
 *
 * @param {string} html - Rendered page
 * @param {import('./render.js').Chunk} chunk - Chunk the text is in
 * @param {number} at - Offset where the text starts
 * @param {string} text - The text
 * @param {Written['endless']} [endless] - What never ends
 * @returns {Written} The text and its line
 */
export function written(html, chunk, at, text, endless = null) {
  return { at, text, line: chunk.line + newlines(html.slice(chunk.start, at)), endless }
}

/**
 * Every tag and comment the author wrote in a chunk.
 *
 * @param {string} html - Rendered page
 * @param {import('./render.js').Chunk} chunk - A raw chunk
 * @returns {Written[]} The markup, in order
 */
export function markupIn(html, chunk) {
  return [...html.slice(chunk.start, chunk.end).matchAll(MARKUP)].map(({ index, 0: text, groups }) =>
    written(html, chunk, chunk.start + index, text, groups.comment ? 'comment' : groups.tag ? 'tag' : null))
}

/**
 * Every `{{` in a chunk. Generated markup has none, so all are the author's.
 *
 * @param {string} html - Rendered page
 * @param {import('./render.js').Chunk} chunk - Any chunk
 * @returns {Written[]} One entry per `{{`, in order
 */
export function mustachesIn(html, chunk) {
  return [...html.slice(chunk.start, chunk.end).matchAll(/{{/g)].map(({ index }) =>
    written(html, chunk, chunk.start + index, MUSTACHE))
}

/**
 * The author's markup an error is on.
 *
 * @param {string} html - Rendered page
 * @param {import('./render.js').Chunk[]} chunks - Chunks of the page
 * @param {number} offset - Offset of the error in the rendered HTML
 * @param {boolean} inTag - The error is inside a tag. When the offset starts a
 *   tag, it is the tag before it that Vue is still reading
 * @returns {Written|null} The tag, or null when the author wrote none there
 */
export function markupAt(html, chunks, offset, inTag) {
  const chunk = chunkAt(chunks, offset)

  if (!chunk?.raw) return null

  const markup = markupIn(html, chunk)
  const index = markup.findIndex(({ at, text }) => offset >= at && offset < at + text.length)
  const before = markup[index - 1]

  if (inTag && before?.endless === 'tag' && markup[index].at === offset) return before

  return markup[index] ?? null
}
