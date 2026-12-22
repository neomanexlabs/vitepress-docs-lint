/**
 * Tags the build refuses or accepts by how they pair up, known HTML tags included.
 *
 * Positive controls sit beside the clean cases.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { findUnclosedElements } from '../src/body.js'
import { faultsIn, page } from './page.js'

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

describe('findUnclosedElements: a mistake whose consequences Vue reports first', () => {
  it('a stray closing tag does not blame the element it ends early', () => {
    assert.deepEqual(faultsIn(['<section>', 'Some </div> text.', '</section>']), [[5, '</div>']])
    assert.deepEqual(
      faultsIn(['<div>', '', 'Some <b>bold</b> </div> text.', '', '</div>']),
      [[6, '</div>']]
    )
  })

  it('a tag that swallows a fenced block does not blame the code in it', () => {
    assert.deepEqual(faultsIn(['The <title> tag.', '', '```js', 'const a = "{{"', '```']), [[4, '<title>']])
  })

  it('an expression that runs into a later one does not blame the element it swallows the end of', () => {
    assert.deepEqual(
      faultsIn(['<div>', '', 'Write {{ first.', '', '</div>', '', 'Then {{ a }} last.']),
      [[6, '{{']]
    )
  })

  it('an element with v-pre is not blamed for the braces it protects', () => {
    assert.deepEqual(
      faultsIn(['A <span v-pre>{{</span> and <p> tag.', '', 'Then {{ a }}.']),
      [[4, '<p>']]
    )
  })

  it('a tag that hides another mistake is still named', () => {
    assert.deepEqual(faultsIn(['The <title> then <x', '', 'end']), [[4, '<title>']])
    assert.deepEqual(faultsIn(['<span v-pre>{{']), [[4, '<span v-pre>'], [4, '{{']])
  })

  it('an open expression closed further down does not blame the block around it', () => {
    assert.deepEqual(
      faultsIn(['<div>', '', 'Write {{ first.', '', '</div>', '', 'Then `{{ a }}` last.']),
      [[6, '{{']]
    )
  })
})
