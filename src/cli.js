#!/usr/bin/env node
/**
 * Command-line entry point.
 *
 * Reads the arguments and the manifest, decides which files to lint, prints one
 * line per fault and owns the process exit. Every rule lives in the modules it
 * imports.
 *
 * Exit codes are a contract callers branch on (pre-commit, CI): 1 means "the
 * listed documents need fixing" and nothing else may produce it, so a crash or
 * a bad invocation is always 2.
 */

import { isAbsolute, posix, relative, resolve, sep } from 'node:path'
import { existsSync } from 'node:fs'

import {
  DEFAULT_WITHHOLD,
  MANIFEST_FILE,
  ManifestError,
  SKIP_DIRECTORIES,
  lintFiles,
  markdownFiles,
  readManifest,
  withheldUnder
} from './lint.js'

/** Process exit codes. */
const EXIT = Object.freeze({ CLEAN: 0, FAULTS: 1, UNEXPECTED: 2 })

const USAGE = `Usage: vitepress-docs-lint [--root <dir>] [--withhold <glob>]... [--no-default-withhold] [files...]

Lint VitePress markdown sources declared in <dir>/${MANIFEST_FILE}.

  --root <dir>            Repository root holding ${MANIFEST_FILE} (default: current directory)
  --withhold <glob>       Leave matching files out of the body check (repeatable)
  --no-default-withhold   Do not apply the default withhold globs:
                          ${DEFAULT_WITHHOLD.join(' ')}
  -h, --help              Show this help

With no files, every declared source root is linted. With files, only .md
files under a declared root are linted; ${MANIFEST_FILE} among them lints every
root. File paths are resolved against the current directory.

Exit codes: 0 clean or nothing to lint, 1 faults found, 2 unexpected error.`

/** An invocation error: reported with the usage text, exit 2. */
class UsageError extends Error {}

/**
 * Parse the argument vector.
 *
 * @param {string[]} argv - Arguments after the script name
 * @returns {{help: boolean, root: string, withhold: string[], defaultWithhold: boolean, files: string[]}}
 *   Parsed options; `root` is resolved against the current directory
 * @throws {UsageError} On an unknown option or a missing option value
 */
function parseArgs(argv) {
  const options = { help: false, root: process.cwd(), withhold: [], defaultWithhold: true, files: [] }
  let onlyFiles = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]

    if (onlyFiles || !arg.startsWith('-') || arg === '-') {
      options.files.push(arg)
    } else if (arg === '--') {
      onlyFiles = true
    } else if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg === '--no-default-withhold') {
      options.defaultWithhold = false
    } else if (arg === '--root' || arg === '--withhold') {
      const value = argv[++i]

      if (value === undefined || value === '') {
        throw new UsageError(`${arg} needs a value`)
      }

      if (arg === '--root') {
        options.root = resolve(value)
      } else {
        options.withhold.push(value)
      }
    } else {
      throw new UsageError(`unknown option ${arg}`)
    }
  }

  return options
}

/**
 * Whether `path` sits inside `dir` (or is `dir`).
 *
 * @param {string} dir - Absolute directory
 * @param {string} path - Absolute path
 * @returns {boolean} True when inside
 */
function isInside(dir, path) {
  const rel = relative(dir, path)

  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * The deepest declared root containing a file, so overlapping roots never lint
 * a file twice and withhold globs see the most specific relative path.
 *
 * @param {string[]} roots - Absolute source roots
 * @param {string} path - Absolute file path
 * @returns {string|undefined} The owning root, or undefined when none contains it
 */
function owningRoot(roots, path) {
  return roots
    .filter(root => isInside(root, path) && !relative(root, path).split(sep).some(s => SKIP_DIRECTORIES.has(s)))
    .sort((a, b) => b.length - a.length)[0]
}

/**
 * Run the CLI.
 *
 * @param {string[]} argv - Arguments after the script name
 * @returns {number} Exit code
 */
function main(argv) {
  const options = parseArgs(argv)

  if (options.help) {
    console.log(USAGE)
    return EXIT.CLEAN
  }

  const manifest = readManifest(options.root)

  if (manifest === null) {
    console.log(`no ${MANIFEST_FILE}, nothing to lint`)
    return EXIT.CLEAN
  }

  const roots = [...new Set(manifest.sources.map(source => resolve(options.root, source.root)))]
  const manifestPath = resolve(options.root, MANIFEST_FILE)
  const lintAll = options.files.length === 0 || options.files.some(file => resolve(file) === manifestPath)

  let candidates

  if (lintAll) {
    candidates = []

    for (const root of roots) {
      if (existsSync(root)) {
        candidates.push(...markdownFiles(root))
      } else {
        console.error(`note: declared source root ${relative(options.root, root) || '.'} does not exist`)
      }
    }
  } else {
    candidates = options.files.filter(file => file.endsWith('.md')).map(file => resolve(file))
  }

  /** @type {Map<string, string>} file -> owning root, deduplicated */
  const owned = new Map()

  for (const file of candidates) {
    const root = owningRoot(roots, file)

    if (root !== undefined && !owned.has(file)) owned.set(file, root)
  }

  const globs = [...(options.defaultWithhold ? DEFAULT_WITHHOLD : []), ...options.withhold]
  const skips = new Map(roots.map(root => [root, withheldUnder(root, globs)]))
  const faults = lintFiles([...owned.keys()], { skip: file => skips.get(owned.get(file))(file) })

  for (const fault of faults) {
    const shown = relative(options.root, fault.path).split(sep).join(posix.sep)

    console.log(`${shown}:${fault.line}: ${fault.reason}`)
  }

  if (faults.length === 0) {
    console.log(`clean: ${owned.size} file(s) checked`)
    return EXIT.CLEAN
  }

  console.log(`${faults.length} fault(s) in ${new Set(faults.map(fault => fault.path)).size} file(s)`)
  return EXIT.FAULTS
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (err) {
  if (err instanceof UsageError) {
    console.error(`vitepress-docs-lint: ${err.message}\n\n${USAGE}`)
  } else if (err instanceof ManifestError) {
    console.error(`vitepress-docs-lint: ${err.message}`)
  } else {
    console.error(`vitepress-docs-lint: unexpected error: ${err && err.message}`)
    console.error(err && err.stack)
  }

  process.exitCode = EXIT.UNEXPECTED
}
