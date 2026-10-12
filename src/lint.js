/**
 * File-level lint: runs both checks over markdown files and collects faults.
 *
 * Every fault is reported, never just the first. Fixing a corpus one fault per
 * run hides how much is broken and turns one fix into many runs, so both checks
 * run on every file and their faults are concatenated: a frontmatter fault
 * never suppresses the body check of the same file, and one faulty file never
 * hides another.
 *
 * This module is also the single home of the source-manifest reading
 * (`docs.config.json`) and of the default withhold list.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

import { findUnclosedElements } from './body.js'
import { lintFrontmatter } from './frontmatter.js'
import { globMatcher } from './glob.js'

/** Name of the manifest that declares a repository's documentation roots. */
export const MANIFEST_FILE = 'docs.config.json'

/**
 * Paths a site does not publish, so their bodies never reach the Vue compiler.
 * Authoring templates exist precisely to carry `<placeholder>` prose. Matched
 * against the prefix-stripped path relative to the source root.
 */
export const DEFAULT_WITHHOLD = Object.freeze([
  '**/security/**',
  '**/results/**',
  '**/_TEMPLATE.md',
  '**/RUN-*.md'
])

/** Directories never worth walking. */
export const SKIP_DIRECTORIES = new Set(['node_modules', '.git', '.vitepress'])

/**
 * @typedef {Object} Fault
 * @property {string} path - Path of the file, as given (or as walked)
 * @property {number} line - 1-based line of the fault in that file
 * @property {string} reason - One-line description of the fault
 */

/**
 * Order faults by path, then line. Plain code-unit comparison keeps the order
 * identical on every machine and locale.
 *
 * @param {Fault} a - First fault
 * @param {Fault} b - Second fault
 * @returns {number} Negative, zero or positive, as `Array.prototype.sort` wants
 */
function byPathThenLine(a, b) {
  if (a.path !== b.path) {
    return a.path < b.path ? -1 : 1
  }

  return a.line - b.line
}

/**
 * Lint exactly the given markdown files.
 *
 * @param {string[]} paths - Files to read
 * @param {Object} [options]
 * @param {(path: string) => boolean} [options.skip] - True to leave a file out
 *   of the BODY check. Its frontmatter is still checked
 * @returns {Fault[]} Every fault, sorted by path then line. Empty when clean
 * @throws {Error} When a file cannot be read
 */
export function lintFiles(paths, { skip = () => false } = {}) {
  const faults = []

  for (const path of paths) {
    const source = readFileSync(path, 'utf-8')
    const frontmatterFault = lintFrontmatter(source)

    if (frontmatterFault) {
      faults.push({ path, line: frontmatterFault.line, reason: frontmatterFault.reason })
    }

    if (!skip(path)) {
      for (const fault of findUnclosedElements(source)) {
        faults.push({ path, line: fault.line, reason: fault.reason })
      }
    }
  }

  return faults.sort(byPathThenLine)
}

/**
 * Every markdown file at or below a directory, in sorted order.
 *
 * @param {string} dir - Directory to walk
 * @param {Object} [options]
 * @param {boolean} [options.recursive=true] - Descend into subdirectories
 * @returns {string[]} File paths joined onto `dir`
 * @throws {Error} When `dir` cannot be read
 */
export function markdownFiles(dir, { recursive = true } = {}) {
  const found = []

  for (const entry of readdirSync(dir).sort()) {
    if (SKIP_DIRECTORIES.has(entry)) continue

    const path = join(dir, entry)

    if (statSync(path).isDirectory()) {
      if (recursive) found.push(...markdownFiles(path, { recursive }))
    } else if (entry.endsWith('.md')) {
      found.push(path)
    }
  }

  return found
}

/**
 * A file's path relative to its source root, with numeric ordering prefixes
 * (`01-`, `2.`) removed from every segment, in POSIX form. Sites publish pages
 * under these stripped paths, so withhold globs are written against them.
 *
 * @param {string} root - Source root
 * @param {string} path - File beneath it
 * @returns {string} Stripped relative path, e.g. `guide/_TEMPLATE.md`
 */
export function strippedRelative(root, path) {
  return relative(root, path)
    .split(sep)
    .map(segment => segment.replace(/^\d+[-.]/, ''))
    .join('/')
}

/**
 * Build the body-check skip predicate for one source root.
 *
 * @param {string} root - Source root the globs are relative to
 * @param {string[]} withhold - Withhold globs
 * @returns {(path: string) => boolean} True when the file is withheld
 */
export function withheldUnder(root, withhold) {
  const matches = globMatcher(withhold)

  return path => matches(strippedRelative(root, path))
}

/**
 * Lint every markdown file below a directory.
 *
 * @param {string} dir - Source root
 * @param {Object} [options]
 * @param {boolean} [options.recursive=true] - Descend into subdirectories
 * @param {(path: string) => boolean} [options.skip] - True to leave a file out
 *   of the BODY check
 * @param {string[]} [options.withhold=[]] - Globs, matched against the
 *   prefix-stripped path relative to `dir`, that also leave a file out of the
 *   BODY check. Withheld files still have their frontmatter checked
 * @returns {Fault[]} Every fault, sorted by path then line
 * @throws {Error} When the directory or a file cannot be read
 */
export function lintRoot(dir, { recursive = true, skip = () => false, withhold = [] } = {}) {
  const withheld = withheldUnder(dir, withhold)

  return lintFiles(markdownFiles(dir, { recursive }), {
    skip: path => skip(path) || withheld(path)
  })
}

/** A `docs.config.json` that cannot be used: invalid JSON or unusable source roots. */
export class ManifestError extends Error {
  name = 'ManifestError'
}

/**
 * Read the documentation manifest of a repository.
 *
 * Only the fields this tool uses are validated: `sources` must be an array and
 * each entry must carry a non-empty string `root`.
 *
 * @param {string} dir - Directory that may hold `docs.config.json`
 * @returns {Object|null} The parsed manifest, or null when there is none
 * @throws {ManifestError} When the file is not valid JSON or lacks usable source roots
 */
export function readManifest(dir) {
  const path = join(dir, MANIFEST_FILE)

  if (!existsSync(path)) {
    return null
  }

  let manifest

  try {
    manifest = JSON.parse(readFileSync(path, 'utf-8'))
  } catch (err) {
    throw new ManifestError(`${path}: not valid JSON (${err.message})`)
  }

  if (!manifest || !Array.isArray(manifest.sources)) {
    throw new ManifestError(`${path}: "sources" must be an array`)
  }

  manifest.sources.forEach((source, index) => {
    if (!source || typeof source.root !== 'string' || source.root.trim() === '') {
      throw new ManifestError(`${path}: sources[${index}].root must be a non-empty string`)
    }
  })

  return manifest
}
