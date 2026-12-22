/**
 * The errors Vue's template parser reports for a page.
 */

import { ErrorCodes } from '@vue/compiler-dom'

import { parseTemplate } from './vue-parser.js'

/** Errors about an opening without its closing, or the reverse. */
export const PAIRING = new Set([
  ErrorCodes.X_MISSING_END_TAG,
  ErrorCodes.X_INVALID_END_TAG,
  ErrorCodes.X_MISSING_INTERPOLATION_END
])

/**
 * An error of Vue's parser.
 *
 * @typedef {Object} TemplateError
 * @property {number} [code] - Vue's error code; none when the parser crashed
 * @property {boolean} [crashed] - True when the parser crashed
 * @property {string} message - Vue's message
 * @property {number} offset - Offset in the HTML. The end of the HTML means the
 *   parser stopped there: something never ended, or the parser crashed
 */

/**
 * Every error Vue's parser reports for a template.
 *
 * @param {string} html - Rendered page
 * @returns {TemplateError[]} Errors in the order Vue raises them
 */
export function templateErrors(html) {
  const errors = []

  try {
    parseTemplate(html, ({ code, message, loc }) =>
      errors.push({ code, message, offset: loc.start.offset }))
  } catch {
    // Some malformed directives crash the parser, and with it the build. The
    // page is refused either way, so it is a fault, not a failure of this tool.
    errors.push({ message: 'the Vue parser crashes on its attributes', offset: html.length, crashed: true })
  }

  return errors
}
