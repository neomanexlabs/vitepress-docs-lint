/**
 * globToRegExp(glob) -> RegExp
 *
 * The withhold globs use a small subset of glob syntax: `*` and `?` stay within
 * one path segment, and a whole-segment `**` matches zero or more segments.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { globToRegExp } from '../src/glob.js'

const CASES = [
  // [glob, path, matches]
  ['**/_TEMPLATE.md', '_TEMPLATE.md', true],
  ['**/_TEMPLATE.md', 'a/b/_TEMPLATE.md', true],
  ['**/_TEMPLATE.md', 'a/x_TEMPLATE.md', false],
  ['**/security/**', 'security/notes.md', true],
  ['**/security/**', 'a/security/b/notes.md', true],
  ['**/security/**', 'insecurity/notes.md', false],
  ['**/RUN-*.md', 'RUN-2026-01.md', true],
  ['**/RUN-*.md', 'a/RUN-x/page.md', false],
  ['docs/*.md', 'docs/page.md', true],
  ['docs/*.md', 'docs/sub/page.md', false],
  ['page?.md', 'page1.md', true],
  ['page?.md', 'page/.md', false],
  ['notes.(draft).md', 'notes.(draft).md', true],
  ['notes.(draft).md', 'notesX(draft).md', false]
]

describe('globToRegExp', () => {
  for (const [glob, path, expected] of CASES) {
    it(`${glob} ${expected ? 'matches' : 'does not match'} ${path}`, () => {
      assert.equal(globToRegExp(glob).test(path), expected)
    })
  }
})
