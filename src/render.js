/**
 * Page rendering that remembers where each piece of output came from.
 *
 * The Vue template compiler reports a fault as an offset into the generated
 * HTML, which matches nothing in the page the author wrote. This module renders
 * a page the way VitePress does and records which output range every token
 * fills and which source line it came from, so an offset can be traced back.
 *
 * It is also the single home of the parser setup. The verdict is only as good
 * as the likeness between this output and the build's, so everything VitePress
 * changes that decides what Vue reads as markup or as an expression is repeated
 * here: the component block rule, the `v-pre` on fenced code, and HTML entities
 * kept as the author wrote them.
 */

import { componentPlugin } from '@mdit-vue/plugin-component'
import MarkdownIt from 'markdown-it'

/**
 * A stretch of rendered output and the source it came from.
 *
 * @typedef {Object} Chunk
 * @property {number} start - Offset of its first character in the output
 * @property {number} end - Offset just past its last character
 * @property {number} line - 0-based body line its source starts on
 * @property {string} source - The markdown it came from
 * @property {boolean} raw - True for raw HTML, which the author wrote and which
 *   reaches the output unchanged. Everything else is generated markup or text
 */

/** A fence language that asks VitePress to leave `{{ }}` live (`js-vue`). */
const LIVE_FENCE = /-vue(?=:|$)/

/**
 * Build the markdown parser with the options and rules VitePress uses.
 *
 * @returns {MarkdownIt} Configured parser
 * @throws {Error} When this markdown-it version has no `html_inline` rule to wrap
 */
function createParser() {
  const md = new MarkdownIt({ html: true, linkify: true }).use(componentPlugin)
  const { escapeHtml } = md.utils

  md.renderer.rules.fence = (tokens, idx) => {
    const { info, content } = tokens[idx]
    const live = LIVE_FENCE.test(info.trim().split(/\s+/)[0])

    return `<pre${live ? '' : ' v-pre'}><code>${escapeHtml(content)}</code></pre>\n`
  }

  // Without the join, an entity stays a token of its own. `&#123;&#123;` must
  // not turn into `{{`, which Vue would read as the start of an expression.
  md.core.ruler.disable('text_join')
  md.renderer.rules.text_special = (tokens, idx) => {
    const { info, markup, content } = tokens[idx]

    return info === 'entity' ? markup : escapeHtml(content)
  }

  recordInlineHtmlOffsets(md)

  return md
}

/**
 * Make every inline HTML token carry its offset in its inline source, so a
 * fault in a multi-line paragraph gets its own line. Child tokens carry no
 * position of their own. Call it after any plugin that replaces the rule.
 *
 * @param {MarkdownIt} md - Parser to change
 * @throws {Error} When the parser has no `html_inline` rule
 */
function recordInlineHtmlOffsets(md) {
  const rule = md.inline.ruler.__rules__.find(({ name }) => name === 'html_inline')?.fn

  if (!rule) {
    throw new Error('markdown-it has no html_inline rule; this markdown-it version is not supported')
  }

  md.inline.ruler.at('html_inline', (state, silent) => {
    const offset = state.pos
    const matched = rule(state, silent)

    if (matched && !silent) {
      state.tokens[state.tokens.length - 1].meta = { offset }
    }

    return matched
  })
}

const parser = createParser()

/**
 * Render a markdown body and map the output back to it.
 *
 * @param {string} body - Markdown with any frontmatter removed
 * @returns {{html: string, chunks: Chunk[]}} The HTML Vue would compile, and
 *   its chunks in order, covering it without gaps
 */
export function renderPage(body) {
  const { renderer, options } = parser
  const env = {}
  const tokens = parser.parse(body, env)
  const chunks = []
  let html = ''
  // Closing tokens and table cells carry no line of their own. The last line
  // seen is theirs: a cell holds a single line, the one its row starts on.
  let line = 0

  const append = (siblings, idx, origin) => {
    const rule = renderer.rules[siblings[idx].type]
    const output = rule
      ? rule(siblings, idx, options, env, renderer)
      : renderer.renderToken(siblings, idx, options)

    chunks.push({ start: html.length, end: html.length + output.length, ...origin })
    html += output
  }

  tokens.forEach((token, idx) => {
    if (token.map) line = token.map[0]

    if (token.type !== 'inline') {
      const raw = token.type === 'html_block' || token.type === 'html_inline'

      // The content of a fence starts below its opening line.
      const first = token.type === 'fence' ? line + 1 : line

      append(tokens, idx, { line: first, source: token.content, raw })
      return
    }

    token.children.forEach((child, childIdx) => {
      const raw = child.type === 'html_inline'
      const before = raw ? token.content.slice(0, child.meta.offset) : ''

      append(token.children, childIdx, {
        line: line + newlines(before),
        source: raw ? child.content : token.content,
        raw
      })
    })
  })

  return { html, chunks }
}

/**
 * Count newlines in a string.
 *
 * @param {string} text - Any text
 * @returns {number} Number of `\n` characters
 */
export function newlines(text) {
  return text.split('\n').length - 1
}
