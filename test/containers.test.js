/**
 * Blocks VitePress builds itself: `:::` containers, code groups, fences and
 * GitHub alerts. What they put in the page decides what Vue sees, so a tag in a
 * title or a label counts, and a tag beside a `:::` marker is ordinary HTML.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { faultsIn } from './page.js'

describe('findUnclosedElements: tags in a container', () => {
  for (const name of ['tip', 'info', 'warning', 'danger', 'details', 'raw', 'v-pre']) {
    it(`a tag alone on the line after ::: ${name} is clean when closed later`, () => {
      assert.deepEqual(faultsIn([`::: ${name}`, '<span>', '', 'Text.', '', '</span>', ':::']), [])
    })

    it(`positive control: the same tag left open in ::: ${name}`, () => {
      assert.deepEqual(faultsIn([`::: ${name}`, '<span>', '', 'Text.', ':::']), [[5, '<span>']])
    })
  }

  it('a tag opened inside and closed outside is a fault at both ends', () => {
    assert.deepEqual(faultsIn(['::: tip', '<section>', '', ':::', '', '</section>']), [
      [5, '<section>'], [9, '</section>']
    ])
  })

  it('a tag closed in an outer container is a fault at both ends', () => {
    assert.deepEqual(
      faultsIn([':::: tip', '::: info', '<section>', '', ':::', '', '</section>', '', '::::']),
      [[6, '<section>'], [10, '</section>']]
    )
  })

  it('a name VitePress does not know stays a paragraph', () => {
    assert.deepEqual(faultsIn(['::: note', '<span>', '', 'Text.', '', '</span>', ':::']), [
      [5, '<span>'], [9, '</span>']
    ])
  })
})

describe('findUnclosedElements: container titles', () => {
  it('are inline markdown, so a tag in one counts', () => {
    assert.deepEqual(faultsIn(['::: tip Use <slug> here', 'Text.', ':::']), [[4, '<slug>']])
    assert.deepEqual(faultsIn(['Text.', '', '::: details The <b> tag', 'x', ':::']), [[6, '<b>']])
  })

  it('are clean with the tag in backticks or closed', () => {
    assert.deepEqual(faultsIn(['::: tip Use `<slug>` here', 'Text.', ':::']), [])
    assert.deepEqual(faultsIn(['::: details The <b>bold</b> tag', 'x', ':::']), [])
  })

  it('are not shown for raw, v-pre and code-group', () => {
    assert.deepEqual(faultsIn(['::: raw <slug>', 'x', ':::']), [])
    assert.deepEqual(faultsIn(['::: v-pre <slug>', 'x', ':::']), [])
    assert.deepEqual(faultsIn(['::: code-group <slug>', '```js', 'a', '```', ':::']), [])
  })

  it('keep an open expression live', () => {
    assert.deepEqual(faultsIn(['::: tip Write {{ first', 'Text.', ':::']), [[4, '{{']])
  })
})

describe('findUnclosedElements: an open expression in ::: v-pre', () => {
  it('is clean, nested containers included', () => {
    assert.deepEqual(faultsIn(['::: v-pre', 'Write {{ first.', ':::']), [])
    assert.deepEqual(faultsIn([':::: v-pre', '::: tip', 'Write {{ first.', ':::', '::::']), [])
  })

  it('positive control: after it, and in another container, it is a fault', () => {
    assert.deepEqual(faultsIn(['::: v-pre', 'x', ':::', '', 'Write {{ first.']), [[8, '{{']])
    assert.deepEqual(faultsIn(['::: raw', 'Write {{ first.', ':::']), [[5, '{{']])
  })
})

describe('findUnclosedElements: labels VitePress does not escape', () => {
  it('a tag in a code group label is a fault at the fence', () => {
    assert.deepEqual(faultsIn([
      '::: code-group',           // 4
      '',                         // 5
      '```js [a.js]',             // 6
      'const a = "<x>"',          // 7
      '```',                      // 8
      '',                         // 9
      '```js [<slug>.js]',        // 10
      'const a = 1',              // 11
      '```',                      // 12
      '',                         // 13
      ':::'                       // 14
    ]), [[10, '<slug>']])
  })

  it('the same label outside a code group is not shown', () => {
    assert.deepEqual(faultsIn(['```js [<slug>.js]', 'const a = 1', '```']), [])
  })

  it('a tag in the data-title of raw HTML in a code group is a fault at its line', () => {
    assert.deepEqual(
      faultsIn(['::: code-group', '<div', '  data-title="<x>">a</div>', '', ':::']),
      [[6, '<x>']]
    )
  })

  it('a tag as the language of a fence is a fault at the fence', () => {
    assert.deepEqual(faultsIn(['Text.', '', '```<slug>', 'a', '```']), [[6, '<slug>']])
  })

  it('a tag in the title of a GitHub alert is a fault, even in backticks', () => {
    assert.deepEqual(faultsIn(['Text.', '', '> [!NOTE] The `<slug>` value', '> Text.']), [[6, '<slug>']])
    assert.deepEqual(faultsIn(['> [!NOTE]', '> The `<slug>` value', '> and <uuid>.']), [[6, '<uuid>']])
  })
})
