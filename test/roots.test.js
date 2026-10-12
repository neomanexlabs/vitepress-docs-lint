/**
 * isInside(dir, path) and owningRoot(roots, path): which declared root owns a
 * file. Pure path arithmetic, so absolute paths are built, never created.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'

import { isInside, owningRoot } from '../src/roots.js'

const BASE = resolve('/repo')
const DOCS = join(BASE, 'docs')
const GUIDES = join(DOCS, 'guides')

describe('isInside', () => {
  it('is true for the directory itself and anything below it', () => {
    assert.equal(isInside(DOCS, DOCS), true)
    assert.equal(isInside(DOCS, join(DOCS, 'a.md')), true)
    assert.equal(isInside(DOCS, join(DOCS, 'sub', 'a.md')), true)
  })

  it('is false for a parent, a sibling and a name that only shares a prefix', () => {
    assert.equal(isInside(DOCS, BASE), false)
    assert.equal(isInside(DOCS, join(BASE, 'other', 'a.md')), false)
    assert.equal(isInside(DOCS, join(BASE, 'docs-old', 'a.md')), false)
  })

  it('treats a name starting with two dots as inside', () => {
    assert.equal(isInside(DOCS, join(DOCS, '..notes.md')), true)
  })
})

describe('owningRoot', () => {
  it('returns the deepest root containing the file', () => {
    assert.equal(owningRoot([DOCS, GUIDES], join(GUIDES, 'a.md')), GUIDES)
    assert.equal(owningRoot([GUIDES, DOCS], join(GUIDES, 'a.md')), GUIDES)
    assert.equal(owningRoot([DOCS, GUIDES], join(DOCS, 'a.md')), DOCS)
  })

  it('returns undefined for a file under no root', () => {
    assert.equal(owningRoot([DOCS], join(BASE, 'README.md')), undefined)
    assert.equal(owningRoot([], join(DOCS, 'a.md')), undefined)
  })

  it('never assigns a file under a skipped directory of the root', () => {
    assert.equal(owningRoot([DOCS], join(DOCS, 'node_modules', 'pkg', 'a.md')), undefined)
    assert.equal(owningRoot([DOCS], join(DOCS, '.vitepress', 'a.md')), undefined)
  })
})
