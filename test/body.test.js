/**
 * findUnclosedElements(source) -> Array<{line, text, reason}>
 *
 * VitePress compiles markdown as a Vue SFC, so a bare `<slug>` in prose is an
 * opening element with no closing tag. Every such element in a document is
 * reported, each at the author's own line.
 *
 * Every "clean" case sits beside a positive control, so a function that always
 * returned an empty list cannot pass this file.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { findUnclosedElements } from '../src/body.js'

describe('findUnclosedElements: every fault in a file', () => {
  it('reports ALL bare placeholders, each with its own line', () => {
    const source = [
      '# Title',                                  // 1
      '',                                         // 2
      'Look up the record by <slug> first.',      // 3
      '',                                         // 4
      'Then confirm it with <uuid> before saving.' // 5
    ].join('\n')

    const faults = findUnclosedElements(source)

    assert.equal(faults.length, 2)
    assert.deepEqual(faults.map(f => [f.line, f.text]), [[3, '<slug>'], [5, '<uuid>']])
    for (const fault of faults) {
      assert.equal(typeof fault.reason, 'string')
      assert.ok(fault.reason.includes(fault.text), `reason names the element: ${fault.reason}`)
    }
  })

  it('reports two faults on the same line separately', () => {
    const faults = findUnclosedElements('First <alpha> then <beta>.')

    assert.deepEqual(faults.map(f => f.text), ['<alpha>', '<beta>'])
    assert.deepEqual(faults.map(f => f.line), [1, 1])
  })

  it('reports a placeholder carrying a space, which Vue reads as an attribute', () => {
    const faults = findUnclosedElements('Given a <declared attr> the request fails.')

    assert.equal(faults.length, 1)
    assert.equal(faults[0].text, '<declared attr>')
  })

  it('a comparison like R<G<B is a fault, because Vue reads it as one', () => {
    // The `>` that closes the accidental element is the blockquote marker on
    // the next line.
    const source = [
      '> Colours `(238,232,254)` and `(30,26,40)`, R<G<B). Evidence:',
      '> `screenshot-dark.png`.'
    ].join('\n')

    const faults = findUnclosedElements(source)

    assert.equal(faults.length, 1)
    assert.ok(faults[0].text.startsWith('<B'))
  })

  it('a clean document is an empty list', () => {
    assert.deepEqual(findUnclosedElements('# Title\n\nOrdinary prose, `<code>` spans and all.'), [])
  })
})

describe('findUnclosedElements: what is not a fault', () => {
  it('known tags, self-closing and closed pairs are left alone', () => {
    assert.deepEqual(findUnclosedElements('Line one<br>line two.'), [])
    assert.deepEqual(findUnclosedElements('<details>\n<summary>More</summary>\nBody\n</details>'), [])
    assert.deepEqual(findUnclosedElements('A <Foo/> self-closing component.'), [])
    assert.deepEqual(findUnclosedElements('<Callout>text</Callout>'), [])

    // Positive control: the detector is alive.
    assert.equal(findUnclosedElements('An unclosed <Callout> element.').length, 1)
  })

  it('placeholders inside an inline code span are ignored', () => {
    assert.deepEqual(findUnclosedElements('Call `records_get(id=<slug>)` to read it.'), [])
    assert.equal(findUnclosedElements('Call records_get(id=<slug>) to read it.').length, 1)
  })

  it('placeholders inside a fenced block are ignored, and lines after it keep their numbers', () => {
    const source = [
      '# Title',                                // 1
      '',                                       // 2
      '```bash',                                // 3
      'curl https://example.com/api/<slug>',    // 4
      '```',                                    // 5
      '',                                       // 6
      '~~~',                                    // 7
      'GET /items/<id>',                        // 8
      '~~~',                                    // 9
      '',                                       // 10
      'Then read <uuid>.'                       // 11
    ].join('\n')

    const faults = findUnclosedElements(source)

    assert.deepEqual(faults.map(f => [f.line, f.text]), [[11, '<uuid>']])
  })
})

describe('findUnclosedElements: code spans pair within a paragraph only', () => {
  it('one stray backtick early does not shift pairing for the rest of the file', () => {
    // Paragraph 1 carries a single unbalanced backtick. With document-wide
    // pairing it would swallow the opener of the next span, flip every later
    // pair, and hide the real placeholder in the last paragraph.
    const lines = ['# Reference', '', 'Set the `verbose flag before running the job.', '']

    for (let i = 0; i < 40; i++) {
      lines.push(`Step ${i}: run \`task-${i}\` and check the output.`)
      lines.push('')
    }

    lines.push('Read `alpha` then pass <id> then `beta` to finish.')
    const expectedLine = lines.length

    const faults = findUnclosedElements(lines.join('\n'))

    assert.equal(faults.length, 1)
    assert.equal(faults[0].text, '<id>')
    assert.equal(faults[0].line, expectedLine)
  })

  it('a lone backtick in prose with no element yields no fault', () => {
    const source = [
      'The ` key sits left of 1 on most keyboards.',
      '',
      'Run `make test` afterwards.',
      '',
      'Then run `make lint` too.'
    ].join('\n')

    assert.deepEqual(findUnclosedElements(source), [])
  })

  it('a stray backtick cannot mask a placeholder in a later paragraph', () => {
    // Without paragraph scoping, the stray backtick pairs with the one in the
    // last paragraph and blanks everything between, including `<name>`.
    const source = [
      'Press ` to open the console.',        // 1
      '',                                    // 2
      'Pass the <name> argument.',           // 3
      '',                                    // 4
      'Done with `exit`.'                    // 5
    ].join('\n')

    const faults = findUnclosedElements(source)

    assert.deepEqual(faults.map(f => [f.line, f.text]), [[3, '<name>']])
  })

  it('a double-backtick span with an inner backtick still masks its content', () => {
    assert.deepEqual(findUnclosedElements('Use ``a ` <x>`` in the template.'), [])
    // Positive control: the same element outside the span is a fault.
    assert.equal(findUnclosedElements('Use a <x> in the template.').length, 1)
  })

  it('a span broken over a soft line break inside one paragraph is still masked', () => {
    assert.deepEqual(findUnclosedElements('Call `records_get(\nid=<slug>)` to read it.'), [])
  })
})
