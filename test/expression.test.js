/**
 * An expression left open: `{{` with no `}}`.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { faultsIn } from './page.js'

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

describe('findUnclosedElements: the line of an open expression', () => {
  const cases = {
    'after one an element with v-pre protects': [['<span v-pre>{{</span>', 'two', 'then {{ open'], 6],
    'after one in a comment': [['<div>', '<!-- {{ -->', 'x', '{{ open', '</div>'], 7],
    'after one in an attribute': [['<div title="{{">', 'x', '{{ open', '</div>'], 6],
    'after one in a link title': [['[a](/b "{{")', 'x', 'then {{ open'], 6],
    'after a code span over two lines': [['a `b', 'c` d', 'then {{ open'], 6],
    'in the second line of a code span': [['a `b', 'c {{ d` e'], 5],
    'after a link that starts its line': [['one', 'https://example.com then {{ open'], 5],
    'after a hard break': [['one\\', 'two  ', 'then {{ open'], 6],
    'in an indented code block': [['Text.', '', '    one', '    two {{'], 7]
  }

  for (const [label, [body, line]] of Object.entries(cases)) {
    it(label, () => assert.deepEqual(faultsIn(body), [[line, '{{']]))
  }
})

describe('findUnclosedElements: one page does not change the verdict of the next', () => {
  it('a page that ends inside a tag with v-pre', () => {
    assert.deepEqual(faultsIn(['<p v-pre title="x']).length, 1)
    assert.deepEqual(faultsIn(['Then {{ open.']), [[4, '{{']])
  })

  it('a page that crashes the parser inside a tag with v-pre', () => {
    faultsIn(['<i v-:x. v-pre title="x'])
    assert.deepEqual(faultsIn(['Then {{ open.']), [[4, '{{']])
  })
})
