/**
 * Preload that makes markdown-it refuse plugins, as an incompatible version
 * would. Used with `node --import` to run the CLI against it.
 */

import MarkdownIt from 'markdown-it'

MarkdownIt.prototype.use = () => {
  throw new Error('parser setup failed')
}
