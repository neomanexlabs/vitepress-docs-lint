/**
 * Page fixtures shared by the body check tests. Every page starts with the same
 * three-line frontmatter, so its body starts on line 4 of the file.
 */

import { findUnclosedElements } from '../src/body.js'

/**
 * Ground truth for the cases below is a one-page `vitepress build`: a page the
 * build rejects with "Element is missing end tag" must report its element at
 * the author's line, and a page the build accepts must be clean.
 */
export const FRONTMATTER = ['---', 'title: t', '---']

/**
 * A page with a three-line frontmatter block, as the build sees it.
 *
 * @param {string[]} body - Body lines
 * @returns {string} Full document text
 */
export function page(body) {
  return [...FRONTMATTER, ...body].join('\n')
}

/**
 * Line and tag of every fault, the part of the result the cases below compare.
 *
 * @param {string[]} body - Body lines, placed after a three-line frontmatter
 * @returns {Array<[number, string]>} One `[line, text]` pair per fault
 */
export function faultsIn(body) {
  return findUnclosedElements(page(body)).map(f => [f.line, f.text])
}
