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

  it('a comparison like R<G<B in prose is not a fault', () => {
    // markdown-it escapes `<G<B)` as text because it is not a valid HTML tag,
    // and the `>` on the next line is a blockquote marker the parser strips.
    // The Vue compiler never sees an element. Verified against a real
    // VitePress build, which succeeds on this page.
    const source = [
      '> Colours `(238,232,254)` and `(30,26,40)`, R<G<B). Evidence:',
      '> `screenshot-dark.png`.'
    ].join('\n')

    assert.deepEqual(findUnclosedElements(source), [])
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

/**
 * Ground truth for the cases below is a one-page `vitepress build`: a page the
 * build rejects with "Element is missing end tag" must report its element at
 * the author's line, and a page the build accepts must be clean.
 */
const FRONTMATTER = ['---', 'title: t', '---']

/**
 * A page with a three-line frontmatter block, as the build sees it.
 *
 * @param {string[]} body - Body lines
 * @returns {string} Full document text
 */
function page(body) {
  return [...FRONTMATTER, ...body].join('\n')
}

describe('findUnclosedElements: code spans end at their inline container', () => {
  it('a stray backtick in a heading cannot mask a fault on the next line', () => {
    const source = page([
      '# Heading with stray `',                 // 4
      'real <id> here and `code`'              // 5
    ])

    assert.deepEqual(findUnclosedElements(source).map(f => [f.line, f.text]), [[5, '<id>']])
  })

  it('a stray backtick in one list item cannot mask a fault in the next', () => {
    const source = page([
      '# A',                                                     // 4
      '',                                                        // 5
      '- first item has a stray ` backtick',                     // 6
      '- second item has a real <id> fault and `code`'           // 7
    ])

    assert.deepEqual(findUnclosedElements(source).map(f => [f.line, f.text]), [[7, '<id>']])
  })

  it('a stray backtick in one table cell cannot mask a fault in the next row', () => {
    const source = page([
      '# A',              // 4
      '',                 // 5
      '| a | b |',        // 6
      '|---|---|',        // 7
      '| stray ` | x |',  // 8
      '| <id> | `y` |'    // 9
    ])

    assert.deepEqual(findUnclosedElements(source).map(f => [f.line, f.text]), [[9, '<id>']])
  })
})

describe('findUnclosedElements: angle brackets that never reach the Vue compiler', () => {
  const clean = {
    'an autolink': 'See <https://example.com/docs> for more.',
    'an email autolink': 'Mail <ops@example.com> please.',
    'a backslash-escaped bracket': 'Pass the \\<id> of the row.',
    'an HTML comment': '<!-- TODO: fill <id> later -->\n\ntext',
    'an indented code block': 'Example:\n\n    GET /items/<id>\n\ndone',
    'a void element such as wbr': 'long<wbr>word'
  }

  for (const [label, body] of Object.entries(clean)) {
    it(`${label} is not a fault`, () => {
      assert.deepEqual(findUnclosedElements(page(['# A', '', body])), [])
    })
  }

  it('positive control: the same page with a bare element is a fault at its line', () => {
    const faults = findUnclosedElements(page(['# A', '', 'Use <id> unsafely.']))

    assert.deepEqual(faults.map(f => [f.line, f.text]), [[6, '<id>']])
  })

  it('an element inside a raw HTML block is a fault at its own line', () => {
    const source = page([
      '<section>',          // 4
      'Fill in <name>.',    // 5
      '</section>'          // 6
    ])

    assert.deepEqual(findUnclosedElements(source).map(f => [f.line, f.text]), [[5, '<name>']])
  })
})

describe('findUnclosedElements: a stray backtick far from the fault', () => {
  it('reports the real element at its exact line after many code-span paragraphs', () => {
    const lines = [...FRONTMATTER, '# Far', '', 'A stray ` backtick in prose.', '']

    for (let i = 1; i <= 200; i++) {
      lines.push(`Paragraph ${i} with \`code ${i}\` span.`)
      lines.push('')
    }

    lines.push('Real fault <id> here.')
    const expectedLine = lines.length

    const faults = findUnclosedElements(lines.join('\n'))

    assert.deepEqual(faults.map(f => [f.line, f.text]), [[expectedLine, '<id>']])
  })
})

/**
 * Line and tag of every fault, the part of the result the cases below compare.
 *
 * @param {string[]} body - Body lines, placed after a three-line frontmatter
 * @returns {Array<[number, string]>} One `[line, text]` pair per fault
 */
function faultsIn(body) {
  return findUnclosedElements(page(body)).map(f => [f.line, f.text])
}

describe('findUnclosedElements: a known HTML tag left open', () => {
  it('in a paragraph over several lines is a fault at its own line', () => {
    assert.deepEqual(faultsIn([
      'The export reads every row',    // 4
      'from the <table> element',      // 5
      'and prints one line for each.'  // 6
    ]), [[5, '<table>']])
  })

  it('in a table cell is a fault at its row', () => {
    assert.deepEqual(faultsIn([
      '| Name | Use |',              // 4
      '|------|-----|',              // 5
      '| rows | plain text |',       // 6
      '| grid | a <table> here |',   // 7
      '| last | plain text |'        // 8
    ]), [[7, '<table>']])
  })

  it('in a heading is a fault at the heading', () => {
    assert.deepEqual(faultsIn([
      '# Title',                    // 4
      '',                           // 5
      '## The <section> element',   // 6
      '',                           // 7
      'Text.'                       // 8
    ]), [[6, '<section>']])
  })

  it('in a list item is one fault, at the item that opens it', () => {
    assert.deepEqual(faultsIn([
      '- first item',       // 4
      '- second <b>item',   // 5
      '- third item'        // 6
    ]), [[5, '<b>']])
  })

  it('does not blame the list around it when the tag swallows the rest of the page', () => {
    // Vue reads everything after `<title>` as text, so it also reports the
    // generated `<li>` and `<ul>` as unclosed. The author wrote neither.
    assert.deepEqual(faultsIn([
      '- first item',        // 4
      '- the <title> tag',   // 5
      '- third item'         // 6
    ]), [[5, '<title>']])
  })

  it('closed in the same place is clean', () => {
    assert.deepEqual(faultsIn(['Press the', '<kbd>x</kbd> key', 'to close.']), [])
    assert.deepEqual(faultsIn(['| Name |', '|------|', '| a <b>bold</b> cell |']), [])
    assert.deepEqual(faultsIn(['## The <b>bold</b> word']), [])
    assert.deepEqual(faultsIn(['- first item', '- second <b>item</b>']), [])
  })
})

describe('findUnclosedElements: tags that do not pair up', () => {
  it('a <div> opened in one paragraph and closed in another is a fault at both ends', () => {
    // markdown-it closes the first paragraph while the `<div>` is still open,
    // so Vue reports the opener as unclosed and the closing tag as invalid.
    assert.deepEqual(faultsIn([
      'Open <div> here.',      // 4
      '',                      // 5
      'Close </div> there.'    // 6
    ]), [[4, '<div>'], [6, '</div>']])
  })

  it('a closing tag that was never opened is a fault at its line', () => {
    assert.deepEqual(faultsIn([
      '# Title',      // 4
      '',             // 5
      'Some text.',   // 6
      '',             // 7
      '</div>',       // 8
      '',             // 9
      'More text.'    // 10
    ]), [[8, '</div>']])
  })

  it('two different mistakes on one page are two faults, in line order', () => {
    assert.deepEqual(faultsIn([
      'Read the <table> element.',   // 4
      '',                            // 5
      'A paragraph with no tags.',   // 6
      '',                            // 7
      'Then </span> appears.'        // 8
    ]), [[4, '<table>'], [8, '</span>']])
  })
})

describe('findUnclosedElements: balanced HTML the build accepts', () => {
  it('a <div> around markdown separated by blank lines is clean', () => {
    assert.deepEqual(faultsIn(['<div>', '', 'Some **bold** text.', '', '</div>']), [])
  })

  it('positive control: the same <div> without its closing tag is a fault', () => {
    assert.deepEqual(faultsIn(['<div>', '', 'Some **bold** text.']), [[4, '<div>']])
  })

  it('nested balanced blocks are clean', () => {
    assert.deepEqual(faultsIn([
      '<div>', '<section>', '', 'A paragraph.', '',
      '<div>', '', '- item', '', '</div>',
      '</section>', '</div>'
    ]), [])
  })

  it('positive control: nested blocks with the inner <div> left open are a fault at that <div>', () => {
    assert.deepEqual(faultsIn([
      '<div>',          // 4
      '<section>',      // 5
      '',               // 6
      'A paragraph.',   // 7
      '',               // 8
      '<div>',          // 9
      '',               // 10
      '- item',         // 11
      '',               // 12
      '</section>',     // 13
      '</div>'          // 14
    ]), [[9, '<div>']])
  })

  it('void tags need no closing tag', () => {
    assert.deepEqual(faultsIn([
      'One<br>two <img src="/a.png" alt="a"> three.', '', '<hr>', '', '<br>'
    ]), [])
  })

  it('positive control: a tag that is not void, beside a void one, is a fault', () => {
    assert.deepEqual(faultsIn(['One<br>two <span> three.']), [[4, '<span>']])
  })

  it('<details> and <summary> pairs are clean', () => {
    assert.deepEqual(faultsIn([
      '<details><summary>More</summary>', '', 'Body text.', '', '</details>'
    ]), [])
  })

  it('positive control: a <summary> left open inside <details> is a fault', () => {
    assert.deepEqual(faultsIn([
      '<details><summary>More', '', 'Body text.', '', '</details>'
    ]), [[4, '<summary>']])
  })
})

describe('findUnclosedElements: a line that starts with a component tag', () => {
  // VitePress adds a block rule for components: a line that STARTS with an
  // unknown tag is raw HTML to its end, so backticks on it are plain text and a
  // closing tag between them really closes the element.
  it('is clean when the closing tag sits in backticks on the same line', () => {
    assert.deepEqual(faultsIn(['<foo> and later the closing tag `</foo>` in code.']), [])
  })

  it('positive control: the same text with the tag mid-line is a fault', () => {
    assert.deepEqual(
      faultsIn(['Use <foo> and later the closing tag `</foo>` in code.']),
      [[4, '<foo>']]
    )
  })
})

describe('findUnclosedElements: every mistake is reported once', () => {
  it('nested unclosed tags are all reported, though Vue names only the innermost', () => {
    assert.deepEqual(faultsIn([
      'Set <host> and the <table>',   // 4
      'before the <b>first run.'      // 5
    ]), [[4, '<host>'], [4, '<table>'], [5, '<b>']])
  })

  it('a mistake hidden by a tag that swallows the page is reported too', () => {
    assert.deepEqual(faultsIn([
      'The <title> tag.',        // 4
      '',                        // 5
      'Then a <slug> in text.'   // 6
    ]), [[4, '<title>'], [6, '<slug>']])
  })

  it('a tag nested in a component that opens and closes on one line is reported', () => {
    assert.deepEqual(faultsIn(['Text.', '', '<Foo>a <b> c</Foo> and more']), [[6, '<b>']])
    // The same line with the inner tag closed is clean.
    assert.deepEqual(faultsIn(['Text.', '', '<Foo>a <b>c</b></Foo> and more']), [])
  })

  it('a tag written over several lines is reported whole, at its first line', () => {
    const source = page([
      'See the <a',               // 4
      '  href="/x?a>b"> link.'    // 5
    ])
    const [fault, ...others] = findUnclosedElements(source)

    assert.deepEqual(others, [])
    assert.deepEqual([fault.line, fault.text], [4, '<a\n  href="/x?a>b">'])
    assert.ok(!fault.reason.includes('\n'), 'the reason stays on one line')
  })
})

describe('findUnclosedElements: the reason says what to change', () => {
  /**
   * @param {string} text - One paragraph
   * @returns {string[]} Reason of every fault in it
   */
  const reasons = text => findUnclosedElements(text).map(f => f.reason)

  it('for an unclosed tag', () => {
    assert.deepEqual(reasons('Read the <table> element.'), [
      'unclosed element <table>: Vue reads it as an HTML tag; wrap it in backticks or close it'
    ])
  })

  it('for a stray closing tag', () => {
    assert.deepEqual(reasons('Then </span> appears.'), [
      'stray closing tag </span>: no element is open for it to close here; remove it or wrap it in backticks'
    ])
  })

  it('for a malformed tag, with the message of the Vue parser', () => {
    assert.deepEqual(reasons('An <a id="1" id="2">x</a> link.'), [
      'malformed HTML <a id="1" id="2">: Duplicate attribute'
    ])
    assert.deepEqual(reasons('An <a id="1" class="2">x</a> link.'), [])
  })
})

describe('findUnclosedElements: a page refused for something no tag explains', () => {
  it('is one fault on the line of the block, with the message of the Vue parser', () => {
    // The author's `<p>` is closed by the end of its paragraph, so the element
    // Vue finds open is the generated one around it.
    assert.deepEqual(findUnclosedElements(page(['# Title', '', 'Use a <p> tag here.'])), [
      { line: 6, text: '', reason: 'Vue cannot compile this page: Element is missing end tag' }
    ])
    assert.deepEqual(findUnclosedElements(page(['# Title', '', 'Use a `<p>` tag here.'])), [])
  })

  it('an unclosed comment is on the first body line and blames no tag around it', () => {
    assert.deepEqual(findUnclosedElements(page(['<div>', '', '<!-- open', '', '</div>'])), [
      { line: 4, text: '', reason: 'Vue cannot compile this page: Unexpected EOF in comment' }
    ])
    assert.deepEqual(findUnclosedElements(page(['<div>', '', '<!-- open -->', '', '</div>'])), [])
  })
})

describe('findUnclosedElements: an expression left open', () => {
  it('in prose or inline code is a fault at its line, and blames no tag around it', () => {
    assert.deepEqual(faultsIn([
      '<div>',                      // 4
      '',                           // 5
      'Shown as {{ name }} and',    // 6
      'then {{ left open.',         // 7
      '',                           // 8
      '</div>'                      // 9
    ]), [[7, '{{']])
    assert.deepEqual(faultsIn(['Write `{{` to start.']), [[4, '{{']])
  })

  it('is clean when closed, in a fenced block, or written as entities', () => {
    assert.deepEqual(faultsIn(['Shown as {{ name }} here.']), [])
    assert.deepEqual(faultsIn(['```js', 'const a = "{{"', '```']), [])
    assert.deepEqual(faultsIn(['Write &#123;&#123; to start.']), [])
  })

  it('positive control: a `-vue` fence keeps expressions live, so it is a fault', () => {
    assert.deepEqual(faultsIn(['```js-vue', 'const a = "{{"', '```']), [[5, '{{']])
  })
})
