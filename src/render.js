/**
 * Page rendering that remembers where each piece of output came from.
 *
 * The Vue template compiler reports a fault as an offset into the generated
 * HTML, which matches nothing in the page the author wrote. This module renders
 * a page the way VitePress does and records which source line each piece of
 * output came from, so an offset can be traced back.
 */

import { BLOCK_RULES } from './blocks.js'
import { getParser } from './parser.js'
import { newlines } from './text.js'

/**
 * A stretch of rendered output and the source it came from.
 *
 * @typedef {Object} Chunk
 * @property {number} start - Offset of its first character in the output
 * @property {number} end - Offset just past its last character
 * @property {number} line - 0-based body line its source starts on. Newlines in
 *   the output of a chunk match newlines in its source
 * @property {boolean} raw - True for text the author wrote that reaches the
 *   output unescaped. Everything else is generated markup or escaped text
 */

/**
 * Render a markdown body and map the output back to it.
 *
 * @param {string} body - Markdown with any frontmatter removed
 * @returns {{html: string, chunks: Chunk[]}} The HTML Vue would compile, and
 *   its chunks in order, covering it without gaps
 */
export function renderPage(body) {
  const md = getParser()
  const env = {}
  const tokens = md.parse(body, env)
  const chunks = []
  let html = ''

  const output = {
    add(piece, line, raw = false) {
      chunks.push({ start: html.length, end: html.length + piece.length, line, raw })
      html += piece
    },
    addInline(markdown, line) {
      const [{ children }] = md.parseInline(markdown, { references: env.references })

      addChildren(children, markdown, line)
    }
  }

  const renderToken = (siblings, idx) => {
    const rule = md.renderer.rules[siblings[idx].type]

    return rule
      ? rule(siblings, idx, md.options, env, md.renderer)
      : md.renderer.renderToken(siblings, idx, md.options)
  }

  const addChildren = (children, source, firstLine) => {
    let line = firstLine

    children.forEach((child, idx) => {
      // A token made after parsing, such as a detected link, has no offset. It
      // replaces text, which never spans lines, so the current line is its own.
      if (child.meta) line = firstLine + newlines(source.slice(0, child.meta.offset))

      if (child.type === 'code_inline') {
        addCode(child, source, line)
      } else {
        output.add(renderToken(children, idx), line, child.type === 'html_inline')
      }

      if (child.type === 'softbreak' || child.type === 'hardbreak') line++
    })
  }

  // markdown-it turns the newlines of a code span into spaces, so each of its
  // source lines is added on its own.
  const addCode = ({ content, markup, meta }, source, firstLine) => {
    const inner = source.slice(meta.offset + markup.length)
    // One space, or newline, is stripped at each end of a padded code span.
    const padding = inner.slice(0, content.length).replace(/\n/g, ' ') === content ? 0 : 1
    const lines = inner.slice(padding, padding + content.length).split('\n')
    const first = firstLine + newlines(inner.slice(0, padding))

    output.add('<code>', firstLine)
    lines.forEach((text, idx) => {
      output.add(md.utils.escapeHtml(text) + (idx < lines.length - 1 ? ' ' : ''), first + idx)
    })
    output.add('</code>', first + lines.length - 1)
  }

  // Closing tokens and table cells carry no line of their own. The last line
  // seen is theirs: a cell holds a single line, the one its row starts on.
  let line = 0

  tokens.forEach((token, idx) => {
    if (token.map) line = token.map[0]

    if (token.type === 'inline') {
      addChildren(token.children, token.content, line)
    } else if (BLOCK_RULES[token.type]) {
      BLOCK_RULES[token.type](tokens, idx, { output, line, md })
    } else {
      output.add(renderToken(tokens, idx), line, token.type === 'html_block' || token.type === 'html_inline')
    }
  })

  return { html, chunks }
}
