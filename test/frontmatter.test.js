/**
 * lintFrontmatter(source) -> {line, reason} | null
 *
 * The frontmatter block goes to a real YAML parser. A fault carries the FILE
 * line of the offending entry (the opening `---` is line 1), so an author can
 * jump straight to it.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { lintFrontmatter } from '../src/frontmatter.js'

describe('lintFrontmatter', () => {
  it('reports an unquoted colon at the file line of the offending key', () => {
    const source = [
      '---',                    // 1
      'title: Sample page',     // 2
      'description: a: b',      // 3
      '---',                    // 4
      '',                       // 5
      '# Sample page'           // 6
    ].join('\n')

    const fault = lintFrontmatter(source)

    assert.notEqual(fault, null)
    assert.equal(fault.line, 3)
    assert.equal(typeof fault.reason, 'string')
    assert.match(fault.reason, /mapping entry/)
    // A one-line cause, never a rendered snippet or a stack trace.
    assert.doesNotMatch(fault.reason, /\n/)
  })

  it('reports the line of a fault deeper in the block', () => {
    const source = [
      '---',                         // 1
      'title: Sample page',          // 2
      'order: 3',                    // 3
      'tags:',                       // 4
      '  - one',                     // 5
      'summary: first: second',      // 6
      '---',                         // 7
      'Body'
    ].join('\n')

    const fault = lintFrontmatter(source)

    assert.notEqual(fault, null)
    assert.equal(fault.line, 6)
  })

  it('valid frontmatter is null, beside a positive control', () => {
    const valid = '---\ntitle: "Quoted: colon"\ndescription: plain text\n---\n\n# Page\n'
    const broken = '---\ntitle: Unquoted: colon\ndescription: plain text\n---\n\n# Page\n'

    assert.equal(lintFrontmatter(valid), null)
    assert.notEqual(lintFrontmatter(broken), null)
  })

  it('a document without frontmatter is null', () => {
    assert.equal(lintFrontmatter('# Page\n\nkey: value: more\n'), null)
  })

  it('an unterminated block is not frontmatter, so it is null', () => {
    // VitePress treats an unterminated block as body text.
    assert.equal(lintFrontmatter('---\ntitle: a: b\n\n# Page\n'), null)
  })
})
