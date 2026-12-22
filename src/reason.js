/**
 * Wording of template faults.
 *
 * Vue's messages describe the generated component ("Element is missing end
 * tag") and never say what to change in the page. The faults an author meets in
 * markdown get their own sentence with the fix in it. Every other parse error is
 * a malformed tag, where Vue's own message is already precise.
 */

import { ErrorCodes } from '@vue/compiler-dom'

const { X_MISSING_END_TAG, X_INVALID_END_TAG, X_MISSING_INTERPOLATION_END } = ErrorCodes

/**
 * Collapse text to a single line.
 *
 * @param {string} text - Any text
 * @returns {string} The text with every line break and its indent made a space
 */
function oneLine(text) {
  return text.trim().replace(/\s*\n\s*/g, ' ')
}

/**
 * The one-line reason for a fault found at a known place in the page.
 *
 * @param {{code: number, message: string}} error - Vue's compiler error
 * @param {string} text - The tag or `{{` exactly as written
 * @returns {string} What is wrong and how to fix it
 */
export function faultReason(error, text) {
  const shown = oneLine(text)

  switch (error.code) {
    case X_MISSING_END_TAG:
      return `unclosed element ${shown}: Vue reads it as an HTML tag; wrap it in backticks or close it`
    case X_INVALID_END_TAG:
      return `stray closing tag ${shown}: no element is open for it to close here; remove it or wrap it in backticks`
    case X_MISSING_INTERPOLATION_END:
      return `unclosed ${shown}: Vue reads it as the start of an expression; close it with }} or put it in a fenced code block`
    default:
      return `malformed HTML ${shown}: ${vueMessage(error)}`
  }
}

/**
 * The one-line reason for a page Vue refuses at a place no author text explains.
 *
 * @param {{message: string}} error - Vue's compiler error
 * @returns {string} Vue's own message, marked as being about the whole page
 */
export function pageReason(error) {
  return `Vue cannot compile this page: ${vueMessage(error)}`
}

/**
 * Vue's message as the end of a sentence.
 *
 * @param {{message: string}} error - Vue's compiler error
 * @returns {string} One line, without the final period
 */
function vueMessage(error) {
  return oneLine(error.message).replace(/\.$/, '')
}
