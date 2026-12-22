/**
 * The wording of each fault, and the faults of a page refused at a place that is
 * not a tag of the author.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { findUnclosedElements } from '../src/body.js'
import { faultsIn, page } from './page.js'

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

describe('findUnclosedElements: an error on generated HTML names the tag that caused it', () => {
  it('a <p> in a paragraph, which Vue reports on the paragraph around it', () => {
    assert.deepEqual(findUnclosedElements(page(['# Title', '', 'Use a <p> tag here.'])), [{
      line: 6,
      text: '<p>',
      reason: 'unclosed element <p>: Vue reads it as an HTML tag; wrap it in backticks or close it'
    }])
    assert.deepEqual(findUnclosedElements(page(['# Title', '', 'Use a `<p>` tag here.'])), [])
  })

  it('beside another mistake, each is a fault', () => {
    assert.deepEqual(faultsIn(['Use a <p> tag here.', '', 'And a <table> there.']), [
      [4, '<p>'], [6, '<table>']
    ])
  })

  it('two of them on one page are two faults', () => {
    assert.deepEqual(faultsIn(['A <p> here.', '', '- one', '- two <li> here']), [
      [4, '<p>'], [7, '<li>']
    ])
  })

  it('a closing tag that ends the generated element is one fault', () => {
    assert.deepEqual(faultsIn(['Text.', '', '- one', '- two </ul> here']), [[7, '</ul>']])
    assert.deepEqual(faultsIn(['Some </p> text.']), [[4, '</p>']])
  })
})

describe('findUnclosedElements: an error on generated HTML with a cause further away', () => {
  it('an expression closed in another block swallows the HTML between them', () => {
    assert.deepEqual(faultsIn(['Text.', '', '- open with `{{`', '- close with }}']), [[6, '{{']])
    assert.deepEqual(faultsIn(['Text.', '', '- open with `{{ x }}`', '- close with }}']), [])
  })

  it('names every tag when two of them share an error', () => {
    assert.deepEqual(faultsIn(['<section><b>', '', 'Text.</section>']), [
      [4, '<section>'], [4, '<b>'], [6, '</section>']
    ])
  })
})

describe('findUnclosedElements: a comment or a tag that never ends', () => {
  it('a comment is one fault where it starts, and blames no tag around it', () => {
    assert.deepEqual(findUnclosedElements(page(['<div>', '', '<!-- open', '', '</div>'])), [{
      line: 6,
      text: '<!-- open',
      reason: 'unclosed comment <!-- open: it hides the rest of the page from Vue; close it with -->'
    }])
    assert.deepEqual(findUnclosedElements(page(['<div>', '', '<!-- open -->', '', '</div>'])), [])
  })

  it('a comment beside another mistake is a second fault', () => {
    assert.deepEqual(faultsIn(['a <table> here', '', '<!-- open', '', 'text']), [
      [4, '<table>'], [6, '<!-- open']
    ])
  })

  it('a tag whose quote never closes is one fault, beside another mistake', () => {
    assert.deepEqual(findUnclosedElements(page(['a <b> here', '', '<div title="x>'])).slice(1), [{
      line: 6,
      text: '<div title="x>',
      reason: 'malformed HTML <div title="x>: the tag never ends; check its quotes and its closing >'
    }])
    assert.deepEqual(faultsIn(['a <b> here', '', '<div title="x>']), [[4, '<b>'], [6, '<div title="x>']])
  })

  it('a tag with no room for its closing bracket keeps the lines after it exact', () => {
    assert.deepEqual(faultsIn(['<div>', '<x', '', '</div>', '', 'A <slug>.']), [[5, '<x'], [9, '<slug>']])
  })

  it('in an HTML block it does not blame the element around it', () => {
    assert.deepEqual(faultsIn(['<section>', 'Some <x', '</section>']), [[5, '<x']])
    assert.deepEqual(faultsIn(['<section>', 'Some <b title="x>', '</section>', '', '## Title']), [
      [5, '<b title="x>']
    ])
  })

  it('a quote that closes inside later generated HTML is still the fault of its tag', () => {
    assert.deepEqual(
      faultsIn(['<div title="x>', '', '```js', 'a', '```', '', '</div>']),
      [[4, '<div title="x>']]
    )
  })
})

describe('findUnclosedElements: attributes that crash the Vue parser', () => {
  it('are a fault at their tag, and hide no other mistake', () => {
    assert.deepEqual(findUnclosedElements(page(['<div v-bind.sync="x">', 'a', '</div>', '', 'A <slug>.'])), [
      {
        line: 4,
        text: '<div v-bind.sync="x">',
        reason: 'malformed HTML <div v-bind.sync="x">: the Vue parser crashes on its attributes'
      },
      {
        line: 8,
        text: '<slug>',
        reason: 'unclosed element <slug>: Vue reads it as an HTML tag; wrap it in backticks or close it'
      }
    ])
  })

  it('are a fault at every such tag, shown as written', () => {
    assert.deepEqual(faultsIn(['<i v-:a.>x</i>', '', 'And <i v-:b.>y</i>.']), [
      [4, '<i v-:a.>'], [6, '<i v-:b.>']
    ])
    assert.deepEqual(faultsIn(['<i v-:a.>x']), [[4, '<i v-:a.>']])
  })

  it('positive control: the same tags with valid attributes are clean', () => {
    assert.deepEqual(faultsIn(['<div v-bind:a.sync="x">', 'a', '</div>', '', '<i v-on:a.once="b">x</i>']), [])
  })
})

describe('findUnclosedElements: an error no text of the author explains', () => {
  it('is a fault on the line of its block, with the message of the Vue parser', () => {
    // The quote ends the class attribute VitePress builds from the language.
    const [fault, ...others] = findUnclosedElements(page(['Text.', '', '```a"b', 'x', '```']))

    assert.deepEqual(others, [])
    assert.deepEqual([fault.line, fault.text], [6, ''])
    assert.match(fault.reason, /^Vue cannot compile this page: Attribute name cannot contain/)
  })

  it('is reported beside another mistake', () => {
    assert.deepEqual(faultsIn(['A <slug> here.', '', '```a"b', 'x', '```']), [[4, '<slug>'], [6, '']])
  })
})
