/**
 * lintFiles(paths, {skip}) -> Array<{path, line, reason}>
 * lintRoot(dir, {recursive, skip, withhold}) -> Array<{path, line, reason}>
 * readManifest(dir) -> manifest object | null
 * DEFAULT_WITHHOLD -> string[]
 *
 * Both checks run on every file and their faults are concatenated: a
 * frontmatter fault never hides a body fault in the same file, and one faulty
 * file never hides another. Results are sorted by path, then line.
 */

import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_WITHHOLD, lintFiles, lintRoot, readManifest } from '../src/lint.js'

const CORPUS = fileURLToPath(new URL('./fixtures/corpus/', import.meta.url))

/** Faults as `relative/path:line`, for readable comparisons. */
function located(faults, root = CORPUS) {
  return faults.map(f => `${relative(root, f.path)}:${f.line}`)
}

describe('lintRoot over the fixture corpus', () => {
  it('reports every fault across every file, sorted by path then line', () => {
    const faults = lintRoot(CORPUS)

    assert.deepEqual(located(faults), [
      'a.md:3',
      'a.md:5',
      'b.md:3',
      'b.md:8',
      'sub/c.md:3'
    ])
    for (const fault of faults) {
      assert.equal(typeof fault.reason, 'string')
      assert.ok(fault.reason.length > 0)
    }
  })

  it('one file with a frontmatter fault AND a body fault reports both', () => {
    const faults = lintRoot(CORPUS).filter(f => relative(CORPUS, f.path) === 'b.md')

    assert.equal(faults.length, 2)
    assert.match(faults[0].reason, /mapping entry/)
    assert.ok(faults[1].reason.includes('<ref>'))
  })

  it('recursive: false stays in the top directory', () => {
    assert.deepEqual(located(lintRoot(CORPUS, { recursive: false })), [
      'a.md:3',
      'a.md:5',
      'b.md:3',
      'b.md:8'
    ])
  })

  it('skip excludes a file from the BODY check only; its frontmatter is still checked', () => {
    const skip = path => relative(CORPUS, path) === 'b.md'

    assert.deepEqual(located(lintRoot(CORPUS, { skip })), [
      'a.md:3',
      'a.md:5',
      'b.md:3',
      'sub/c.md:3'
    ])
  })
})

describe('lintFiles', () => {
  it('lints exactly the given files, sorted by path then line', () => {
    const files = [join(CORPUS, 'sub/c.md'), join(CORPUS, 'clean.md'), join(CORPUS, 'b.md')]

    assert.deepEqual(located(lintFiles(files)), ['b.md:3', 'b.md:8', 'sub/c.md:3'])
  })

  it('skip excludes a file from the body check only', () => {
    const files = [join(CORPUS, 'a.md'), join(CORPUS, 'b.md')]
    const skip = path => path.endsWith('b.md')

    assert.deepEqual(located(lintFiles(files, { skip })), ['a.md:3', 'a.md:5', 'b.md:3'])
  })

  it('a clean file yields no faults', () => {
    assert.deepEqual(lintFiles([join(CORPUS, 'clean.md')]), [])
  })
})

describe('DEFAULT_WITHHOLD', () => {
  let root

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'vdl-withhold-'))
    const write = (path, content) => {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), content)
    }

    // Each withheld file carries a body fault that must NOT be reported.
    write('01-guide/_TEMPLATE.md', 'Replace <placeholder> with a value.\n')
    write('_TEMPLATE.md', 'Replace <placeholder> here too.\n')
    write('02-security/notes.md', 'Rotate the <secret> value.\n')
    write('reports/03-results/run.md', 'Outcome for <case>.\n')
    write('04-runs/RUN-2026-01.md', 'Run of <suite>.\n')
    // A withheld file still has its frontmatter checked.
    write('05-howto/_TEMPLATE.md', '---\ntitle: a: b\n---\n\nUse <thing>.\n')
    // A published file is checked normally: the positive control.
    write('06-guide/page.md', 'Publish the <slug> page.\n')
  })

  after(() => rmSync(root, { recursive: true, force: true }))

  it('equals the documented default list', () => {
    assert.deepEqual(DEFAULT_WITHHOLD, [
      '**/security/**',
      '**/results/**',
      '**/_TEMPLATE.md',
      '**/RUN-*.md'
    ])
  })

  it('matches prefix-stripped paths relative to the root, for the body check only', () => {
    const faults = lintRoot(root, { withhold: DEFAULT_WITHHOLD })

    assert.deepEqual(located(faults, root), ['05-howto/_TEMPLATE.md:2', '06-guide/page.md:1'])
  })

  it('without withhold globs every body fault is reported', () => {
    assert.equal(lintRoot(root).length, 8)
  })
})

describe('readManifest', () => {
  let root

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'vdl-manifest-'))
  })

  after(() => rmSync(root, { recursive: true, force: true }))

  it('is null when the directory has no docs.config.json', () => {
    assert.equal(readManifest(root), null)
  })

  it('returns the parsed manifest when present', () => {
    const manifest = { name: 'example', sources: [{ name: 'docs', root: './docs' }] }
    writeFileSync(join(root, 'docs.config.json'), JSON.stringify(manifest))

    assert.deepEqual(readManifest(root), manifest)
  })

  it('throws on malformed JSON', () => {
    writeFileSync(join(root, 'docs.config.json'), '{ "name": ')

    assert.throws(() => readManifest(root))
  })
})
