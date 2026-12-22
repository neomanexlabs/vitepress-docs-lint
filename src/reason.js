/**
 * Wording of body faults.
 *
 * Vue's messages describe the generated component ("Element is missing end
 * tag") and never say what to change in the page. The mistakes an author makes
 * in markdown get their own sentence with the fix in it. For a malformed tag
 * Vue's own message is already precise.
 */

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
 * The one-line reason for a mistake.
 *
 * @param {import('./mistakes.js').Mistake} mistake - The mistake
 * @returns {string} What is wrong and how to fix it
 */
export function faultReason({ kind, text, message }) {
  const shown = oneLine(text)
  const detail = oneLine(message).replace(/\.$/, '')

  switch (kind) {
    case 'open':
      return `unclosed element ${shown}: Vue reads it as an HTML tag; wrap it in backticks or close it`
    case 'close':
      return `stray closing tag ${shown}: no element is open for it to close here; remove it or wrap it in backticks`
    case 'expression':
      return `unclosed ${shown}: Vue reads it as the start of an expression; close it with }} or put it in a fenced code block`
    case 'comment':
      return `unclosed comment ${shown}: it hides the rest of the page from Vue; close it with -->`
    case 'tag':
      return `malformed HTML ${shown}: the tag never ends; check its quotes and its closing >`
    case 'malformed':
      return `malformed HTML ${shown}: ${detail}`
    default:
      return `Vue cannot compile this page: ${detail}`
  }
}
