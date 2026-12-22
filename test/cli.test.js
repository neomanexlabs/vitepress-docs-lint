/**
 * CLI contract: vitepress-docs-lint [--root <dir>] [--withhold <glob>]...
 *                                   [--no-default-withhold] [files...]
 *
 * - No docs.config.json in the root: "nothing to lint", exit 0.
 * - No files: every declared source root is linted.
 * - Files: only `.md` files under a declared root; docs.config.json among them
 *   means every root.
 * - One `path:line: reason` line per fault, then `N fault(s) in M file(s)`.
 * - Exit 0 clean, 1 on any fault, 2 on an unexpected error.
 */

import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url))

const MANIFEST = {
  name: 'example',
  title: 'Example',
  sources: [
    { name: 'docs', title: 'Documentation', root: 'docs' },
    { name: 'guides', title: 'Guides', root: './guides' }
  ]
}

const FRONTMATTER_AND_BODY_FAULT = [
  '---',                          // 1
  'title: Broken page',           // 2
  'description: a: b',            // 3
  '---',                          // 4
  '',                             // 5
  '# Broken page',                // 6
  '',                             // 7
  'Look up the <slug> value.'     // 8
].join('\n')

let repo

function write(path, content) {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), content)
}

function run(args = [], cwd = repo) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf-8' })

  return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** The `path:line` part of every fault line, in output order. */
function faultLocations(stdout) {
  return stdout
    .split('\n')
    .map(line => line.match(/^(\S+\.md:\d+): \S/))
    .filter(Boolean)
    .map(match => match[1])
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'vdl-cli-'))
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('CLI without a manifest', () => {
  it('is a no-op: exit 0 and says there is nothing to lint', () => {
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)

    const { code, stdout } = run()

    assert.equal(code, 0)
    assert.match(stdout, /nothing to lint/)
  })

  it('stays a no-op when files are passed', () => {
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)

    const { code, stdout } = run(['docs/bad.md'])

    assert.equal(code, 0)
    assert.match(stdout, /nothing to lint/)
  })
})

describe('CLI with a manifest, no file arguments', () => {
  beforeEach(() => {
    write('docs.config.json', JSON.stringify(MANIFEST))
  })

  it('lints every declared root and reports every fault with path:line', () => {
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)
    write('docs/clean.md', '# Clean\n\nNothing wrong here.\n')
    write('guides/sub/worse.md', '# Worse\n\nSend the <token> header.\n')

    const { code, stdout } = run()

    assert.equal(code, 1)
    assert.deepEqual(faultLocations(stdout), ['docs/bad.md:3', 'docs/bad.md:8', 'guides/sub/worse.md:3'])
    assert.match(stdout, /^docs\/bad\.md:3: .*mapping entry/m)
    assert.match(stdout, /^docs\/bad\.md:8: .*<slug>/m)
    assert.match(stdout, /3 fault\(s\) in 2 file\(s\)/)
  })

  it('exits 0 on a clean corpus', () => {
    write('docs/clean.md', '# Clean\n\nA `<code>` span and a <br> tag.\n')
    write('guides/intro.md', '---\ntitle: "Intro: quoted"\n---\n\n# Intro\n')

    const { code, stdout } = run()

    assert.equal(code, 0)
    assert.deepEqual(faultLocations(stdout), [])
  })

  it('ignores markdown outside the declared roots', () => {
    write('docs/clean.md', '# Clean\n')
    write('notes/bad.md', FRONTMATTER_AND_BODY_FAULT)

    const { code } = run()

    assert.equal(code, 0)
  })

  it('withholds the default globs from the body check, not the frontmatter check', () => {
    write('docs/01-guide/_TEMPLATE.md', 'Replace <placeholder> here.\n')
    write('docs/02-howto/_TEMPLATE.md', '---\ntitle: a: b\n---\n\nUse <thing>.\n')

    const { code, stdout } = run()

    assert.equal(code, 1)
    assert.deepEqual(faultLocations(stdout), ['docs/02-howto/_TEMPLATE.md:2'])
  })

  it('--no-default-withhold checks withheld files too', () => {
    write('docs/01-guide/_TEMPLATE.md', 'Replace <placeholder> here.\n')

    const { code, stdout } = run(['--no-default-withhold'])

    assert.equal(code, 1)
    assert.deepEqual(faultLocations(stdout), ['docs/01-guide/_TEMPLATE.md:1'])
  })

  it('--withhold adds a glob to the body-check exclusions', () => {
    write('docs/03-drafts/wip.md', 'Draft with <todo>.\n')

    assert.equal(run().code, 1)
    assert.equal(run(['--withhold', '**/drafts/**']).code, 0)
  })

  it('--root lints a repo other than the working directory', () => {
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)
    const elsewhere = mkdtempSync(join(tmpdir(), 'vdl-cwd-'))

    try {
      const { code, stdout } = run(['--root', repo], elsewhere)

      assert.equal(code, 1)
      assert.match(stdout, /bad\.md:3: /)
      assert.match(stdout, /2 fault\(s\) in 1 file\(s\)/)
    } finally {
      rmSync(elsewhere, { recursive: true, force: true })
    }
  })
})

describe('CLI with file arguments', () => {
  beforeEach(() => {
    write('docs.config.json', JSON.stringify(MANIFEST))
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)
    write('guides/worse.md', 'Send the <token> header.\n')
    write('outside/bad.md', FRONTMATTER_AND_BODY_FAULT)
  })

  it('a faulty markdown file outside every declared root is ignored', () => {
    const { code } = run(['outside/bad.md'])

    assert.equal(code, 0)
  })

  it('lints only the given files that sit under a declared root', () => {
    const { code, stdout } = run(['docs/bad.md', 'outside/bad.md', 'src/index.js'])

    assert.equal(code, 1)
    assert.deepEqual(faultLocations(stdout), ['docs/bad.md:3', 'docs/bad.md:8'])
    assert.match(stdout, /2 fault\(s\) in 1 file\(s\)/)
  })

  it('docs.config.json among the files lints every declared root', () => {
    const { code, stdout } = run(['docs.config.json'])

    assert.equal(code, 1)
    assert.deepEqual(faultLocations(stdout), ['docs/bad.md:3', 'docs/bad.md:8', 'guides/worse.md:1'])
    assert.match(stdout, /3 fault\(s\) in 2 file\(s\)/)
  })
})

describe('CLI unexpected errors', () => {
  it('a malformed docs.config.json exits 2', () => {
    write('docs.config.json', '{ "name": "example", "sources": [')
    write('docs/bad.md', FRONTMATTER_AND_BODY_FAULT)

    const { code } = run()

    assert.equal(code, 2)
  })

  it('a manifest without a sources array exits 2 with one line naming the file, no stack trace', () => {
    write('docs.config.json', '{ "title": "example", "nav": [] }')

    const { code, stderr } = run()

    assert.equal(code, 2)
    assert.match(stderr, /docs\.config\.json: "sources" must be an array/)
    assert.doesNotMatch(stderr, /^\s+at /m)
  })
})

describe('a parser that cannot be set up', () => {
  it('is an unexpected error, exit 2, not a fault in the pages', () => {
    write('docs.config.json', JSON.stringify(MANIFEST))
    write('docs/page.md', '# Clean page')

    const preload = new URL('./fixtures/broken-parser.js', import.meta.url).href
    const result = spawnSync(process.execPath, ['--import', preload, CLI], { cwd: repo, encoding: 'utf-8' })

    assert.equal(result.status, 2)
    assert.match(result.stderr, /unexpected error: parser setup failed/)
    assert.equal(result.stdout, '')
  })
})
