/**
 * The markdown parser, set up the way VitePress sets up its own.
 *
 * The verdict is only as good as the likeness between our HTML and the build's,
 * so everything VitePress changes that decides what Vue reads as markup or as an
 * expression is repeated here or in `blocks.js`: the component block rule, its
 * custom blocks, and HTML entities kept as the author wrote them.
 */

import { componentPlugin } from '@mdit-vue/plugin-component'
import MarkdownIt from 'markdown-it'

import { useVitePressBlocks } from './blocks.js'

let parser

/**
 * The shared parser. It is built on first use, not at import, so that a failed
 * setup reaches the caller as an error it can handle.
 *
 * @returns {MarkdownIt} Configured parser
 */
export function getParser() {
  parser ??= createParser()

  return parser
}

/**
 * Build the markdown parser with the options and rules VitePress uses.
 *
 * @returns {MarkdownIt} Configured parser
 */
function createParser() {
  const md = new MarkdownIt({ html: true, linkify: true }).use(componentPlugin).use(useVitePressBlocks)
  const { escapeHtml } = md.utils

  // Without the join, an entity stays a token of its own. `&#123;&#123;` must
  // not turn into `{{`, which Vue would read as the start of an expression.
  md.core.ruler.disable('text_join')
  md.renderer.rules.text_special = (tokens, idx) => {
    const { info, markup, content } = tokens[idx]

    return info === 'entity' ? markup : escapeHtml(content)
  }

  recordInlineOffsets(md)

  return md
}

/**
 * Make every inline token carry the offset in its inline source at which it was
 * created. markdown-it gives inline tokens no position, and without one a fault
 * in a paragraph of several lines cannot get its own line.
 *
 * @param {MarkdownIt} md - Parser to change
 */
function recordInlineOffsets(md) {
  md.inline.State = class extends md.inline.State {
    push(...args) {
      const token = super.push(...args)

      token.meta = { offset: this.pos }

      return token
    }
  }
}
