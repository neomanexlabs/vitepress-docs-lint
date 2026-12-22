/**
 * Small text helpers shared by the body check modules.
 */

/**
 * Count newlines in a string.
 *
 * @param {string} text - Any text
 * @returns {number} Number of `\n` characters
 */
export function newlines(text) {
  return text.split('\n').length - 1
}

/**
 * Replace text with spaces of the same length, so that offsets after it hold.
 *
 * @param {string} text - Any text
 * @returns {string} Spaces, with every newline kept
 */
export function blank(text) {
  return text.replace(/[^\n]/g, ' ')
}
